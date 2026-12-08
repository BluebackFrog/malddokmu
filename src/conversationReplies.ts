import { maxChatMessages, registerLocalReply, requestReply, type ChatMessage, type TrialReceipt, type TurnRequest } from './chat';
import { answer, type Exchange, type FriendId, type Turn } from './conversation';

type ConversationReply = Turn & { trial?: TrialReceipt };

type ReplyOptions = TurnRequest & {
  friend: FriendId;
  turn: Turn;
  opener: string;
  message: string;
  recent: Exchange[];
  archive: readonly Exchange[];
  deviceOnly: boolean;
};

export async function conversationReply({ friend, turn, opener, message, recent, archive, deviceOnly, guest, turnId, signal }: ReplyOptions): Promise<ConversationReply> {
  const topic = turn.topic;
  if (process.env.EXPO_PUBLIC_CHAT_MODE === 'device') {
    return answer(friend, turn, message, archive);
  }

  const request = { guest, turnId, signal };
  if (deviceOnly || topic === '끝말잇기') {
    const next = answer(friend, turn, message, archive);
    const trial = await registerLocalReply(friend, next.text, request);
    return { ...next, trial };
  }

  const pairs = Math.floor((maxChatMessages - 1) / 2);
  const messages: ChatMessage[] = [];
  if (recent.length <= pairs) messages.push({ role: 'assistant', content: opener });
  for (const exchange of recent.slice(-pairs)) {
    messages.push({ role: 'user', content: exchange.sent }, { role: 'assistant', content: exchange.reply });
  }
  messages.push({ role: 'user', content: message });
  const { reply, sources, ...trial } = await requestReply({ friend, topic, messages }, request);
  const next: Turn = { topic, word: turn.word, text: reply, sent: message, sources, pose: topic === '유머' ? 'wave' : 'relax' };
  return { ...next, trial };
}
