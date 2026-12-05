import { useEffect, useRef, useState } from 'react';

import { ChatServiceError, chatTextLength, maxInputLength } from './chat';
import { greetingTurn, startTopic, type Exchange, type FriendId, type Topic, type Turn } from './conversation';
import { conversationReply } from './conversationReplies';
import { saveExchange, savePreferredFriend, saveSpeechMuted, withExchange, type ConversationArchive } from './conversationStorage';
import type { SpokenReply } from './replyAudio';
import { newHistoryId } from './history/device';
import type { ConversationRecord } from './history/types';
import { useHistorySync } from './history/useHistorySync';

type Chat = { turn: Turn; opener: string; id: string; recent: Exchange[]; replyNotice?: string };
export type SendFailure = { error: string; preferDevice?: boolean };
type SendResult = { ok: true } | ({ ok: false } & SendFailure);

function newChat(turn: Turn): Chat {
  return { turn, opener: turn.text, id: newHistoryId(), recent: [] };
}

export function useConversation(initial: ConversationArchive, readFailed: boolean, userId?: string, guest = false) {
  const [archive, setArchive] = useState(initial);
  const [friend, setFriend] = useState(initial.friend);
  const [chat, setChat] = useState(() => newChat(greetingTurn(initial.friend)));
  const [pendingExchange, setPendingExchange] = useState<{ id: string; sent: string; topic: Topic }>();
  const pending = pendingExchange?.sent ?? '';
  const [spokenReply, setSpokenReply] = useState<SpokenReply>();
  const [localNotice, setLocalNotice] = useState('');
  const { historyNotice, saveRecord } = useHistorySync(userId, !guest);
  const chats = useRef(new Map<string, Chat>());
  const topics = useRef(new Map<FriendId, Topic>());
  const currentRequest = useRef<AbortController | null>(null);

  useEffect(() => () => {
    currentRequest.current?.abort();
    currentRequest.current = null;
  }, []);

  function cancel() {
    setSpokenReply(undefined);
    currentRequest.current?.abort();
    currentRequest.current = null;
    setPendingExchange(undefined);
  }

  function remember(write: Promise<ConversationArchive>) {
    void write.catch(() => setLocalNotice('이 기기에 일부 대화를 저장하지 못했어요.'));
  }

  function select(nextFriend: FriendId, nextTopic: Topic) {
    if (nextFriend === friend && nextTopic === chat.turn.topic) return;
    cancel();
    const next = chats.current.get(nextFriend + '/' + nextTopic);
    const firstVisit = !next && nextFriend !== friend && nextTopic === '말동무';
    setChat(next ?? newChat(firstVisit ? greetingTurn(nextFriend) : startTopic(nextFriend, nextTopic)));
    topics.current.set(nextFriend, nextTopic);
    if (nextFriend !== friend) {
      setFriend(nextFriend);
      setArchive(current => ({ ...current, friend: nextFriend }));
      if (!readFailed) remember(savePreferredFriend(nextFriend, userId));
    }
  }

  function selectFriend(nextFriend: FriendId) {
    if (nextFriend !== friend) select(nextFriend, topics.current.get(nextFriend) ?? '말동무');
  }

  async function send(raw: string, deviceOnly = false): Promise<SendResult | undefined> {
    const message = raw.trim();
    if (!message || chatTextLength(message) > maxInputLength || currentRequest.current) return;
    const controller = new AbortController();
    currentRequest.current = controller;
    const base: Omit<ConversationRecord, 'status' | 'reply'> = {
      id: newHistoryId(), conversationId: chat.id, sentAt: new Date().toISOString(),
      topic: chat.turn.topic, friend, mode: '일반', prompt: message,
    };
    setPendingExchange({ id: base.id, sent: message, topic: base.topic });
    const timer = setTimeout(() => controller.abort(), 65_000);
    try {
      const { replyNotice, ...next } = await conversationReply({
        friend, turn: chat.turn, opener: chat.opener, message, recent: chat.recent,
        archive: archive.chats[friend + '/' + chat.turn.topic] ?? [], deviceOnly: guest || deviceOnly, signal: controller.signal,
      });
      if (currentRequest.current !== controller || controller.signal.aborted) throw new Error('Canceled');
      const exchange = { id: base.id, sent: message, reply: next.text, sources: next.sources, healthSource: next.healthSource };
      const key = friend + '/' + next.topic;
      const previous = next.topic === chat.turn.topic ? chat : chats.current.get(key) ?? newChat(next);
      // 기기에서 처리한 짧은 명령은 제외하고, 일상 대화의 질문과 대답은 다음 모델 요청에도 이어 준다.
      const recent = next.localOnly && next.topic === '말동무' && next.cue === undefined ? previous.recent : [...previous.recent, exchange].slice(-5);
      const updated = { ...previous, turn: next, recent, replyNotice };
      chats.current.set(key, updated);
      topics.current.set(friend, next.topic);
      setChat(updated);
      setSpokenReply({
        id: base.id, friend, text: next.text,
        deviceOnly: guest || deviceOnly || process.env.EXPO_PUBLIC_CHAT_MODE === 'device' || !!process.env.EXPO_PUBLIC_LOCAL_MODEL_URL,
      });
      setArchive(current => withExchange(current, friend, next.topic, exchange));
      if (!readFailed) remember(saveExchange(friend, next.topic, exchange, userId));
      void saveRecord({ ...base, conversationId: updated.id, topic: next.topic, status: '완료', reply: next.text });
      return { ok: true };
    } catch (error) {
      if (currentRequest.current !== controller) {
        void saveRecord({ ...base, status: '취소', reply: '' });
        return;
      }
      void saveRecord({ ...base, status: '오류', reply: '' });
      if (controller.signal.aborted) return { ok: false, error: '답변이 늦어지고 있어요. 다시 보내 주세요.' };
      if (error instanceof ChatServiceError) return { ok: false, error: error.message, preferDevice: error.code === 'daily_limit' };
      return { ok: false, error: '답변을 받지 못했어요. 연결을 확인하고 다시 보내 주세요.' };
    } finally {
      clearTimeout(timer);
      if (currentRequest.current === controller) {
        currentRequest.current = null;
        setPendingExchange(undefined);
      }
    }
  }

  function rememberMute(muted: boolean) {
    if (!readFailed) remember(saveSpeechMuted(muted, userId));
  }

  const notice = readFailed ? '이전 대화를 불러오지 못했어요. 기기에 남아 있는 기록은 보존됩니다.' : localNotice || historyNotice || chat.replyNotice;
  return { friend, turn: chat.turn, archive, pending, pendingExchange, spokenReply, rememberMute, notice, selectFriend, selectTopic: (topic: Topic) => select(friend, topic), send, cancel };
}
