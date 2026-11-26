import type { FriendId, Topic } from './conversation';

export type ChatMessage = { role: 'user' | 'assistant'; content: string };
export type ChatRequest = {
  friend: FriendId;
  topic: Exclude<Topic, '끝말잇기'>;
  messages: ChatMessage[];
};

export const maxChatMessages = 10;
export const maxInputLength = 160;
export const maxReplyLength = 1400;

export class ChatServiceError extends Error {}

export async function requestReply(chat: ChatRequest, signal: AbortSignal): Promise<string> {
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(chat),
    signal,
  });
  const body = await response.json();
  if (!response.ok) throw new ChatServiceError(body.error || '답변을 받지 못했어요. 잠시 후 다시 보내 주세요.');
  if (typeof body.reply !== 'string' || !body.reply.trim()) throw new ChatServiceError('빈 답변이 도착했어요. 다시 보내 주세요.');
  return body.reply;
}
