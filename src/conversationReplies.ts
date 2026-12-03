import { ChatServiceError, maxChatMessages, requestReply, type ChatMessage } from './chat';
import { answer, type Exchange, type FriendId, type Turn } from './conversation';
import { getLocalModelConfig, requestLocalReply } from './localModel';

type ConversationReply = Turn & { replyNotice?: string };

type ReplyOptions = {
  friend: FriendId;
  turn: Turn;
  opener: string;
  message: string;
  recent: Exchange[];
  archive: readonly Exchange[];
  deviceOnly: boolean;
  signal: AbortSignal;
};

export async function conversationReply({ friend, turn, opener, message, recent, archive, deviceOnly, signal }: ReplyOptions): Promise<ConversationReply> {
  const topic = turn.topic;
  const local = getLocalModelConfig();
  if (deviceOnly || topic === '끝말잇기' || process.env.EXPO_PUBLIC_CHAT_MODE === 'device' || local) {
    const next = answer(friend, turn, message, archive);
    if (deviceOnly || !local || process.env.EXPO_PUBLIC_CHAT_MODE === 'device' || next.topic !== '말동무' || next.localOnly) {
      return next;
    }
    try {
      const reply = await requestLocalReply(local, { friend, message, history: recent, signal });
      return { ...next, text: reply, cue: undefined, suggestion: undefined };
    } catch (error) {
      if (signal.aborted) throw error;
      // 작은 로컬 모델이 제시간에 대사를 완성하지 못하거나 답변 검사를 통과하지 못할 수 있다.
      return { ...next, replyNotice: '로컬 AI 답변을 받지 못해 기기 답변을 표시했어요.' };
    }
  }
  if (process.env.EXPO_PUBLIC_LOCAL_MODEL_URL || process.env.EXPO_PUBLIC_LOCAL_MODEL_NAME) {
    throw new ChatServiceError('로컬 모델의 주소와 이름을 확인해 주세요.');
  }

  const pairs = Math.floor((maxChatMessages - 1) / 2);
  const messages: ChatMessage[] = [];
  if (recent.length <= pairs) messages.push({ role: 'assistant', content: opener });
  for (const exchange of recent.slice(-pairs)) {
    messages.push({ role: 'user', content: exchange.sent }, { role: 'assistant', content: exchange.reply });
  }
  messages.push({ role: 'user', content: message });
  const { reply, sources } = await requestReply({ friend, topic, messages }, signal);
  const next: Turn = { topic, word: turn.word, text: reply, sent: message, sources, pose: topic === '유머' ? 'wave' : 'relax' };
  return next;
}
