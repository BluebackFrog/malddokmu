import type { FriendId, Topic } from './conversation';

export type ChatMessage = { role: 'user' | 'assistant'; content: string };
export type ChatRequest = {
  friend: FriendId;
  topic: Exclude<Topic, '끝말잇기'>;
  messages: ChatMessage[];
};

export const maxChatMessages = 10;
export const maxInputLength = 160;
// 예전 앱에서 이미 표시했던 긴 답변도 대화 기록으로 받을 수 있다.
export const maxHistoryReplyLength = 1400;
export const replyCharacterLimit = 60;
export type ChatSource = { title: string; url: string };
export type ChatAnswer = { reply: string; sources?: ChatSource[] };

export class ChatServiceError extends Error {}

export async function requestReply(chat: ChatRequest, signal: AbortSignal): Promise<ChatAnswer> {
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(chat),
    signal,
  });
  const body = await response.json();
  if (!response.ok) throw new ChatServiceError(body.error || '답변을 받지 못했어요. 잠시 후 다시 보내 주세요.');
  if (typeof body.reply !== 'string' || !body.reply.trim()) throw new ChatServiceError('빈 답변이 도착했어요. 다시 보내 주세요.');
  return { reply: body.reply, sources: body.sources };
}
