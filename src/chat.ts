import { invalidateSession, sessionHeaders } from './auth/state';
import { countGraphemes } from 'unicode-segmenter/grapheme';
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

// 말풍선과 입력 길이를 같은 기준으로 센다. 일반 이모지도 한 글자다.
export function chatTextLength(text: string): number {
  return countGraphemes(text);
}

export class ChatServiceError extends Error {
  constructor(message: string, public readonly code?: 'daily_limit') { super(message); }
}

function isReplySource(value: unknown): value is ChatSource {
  if (!value || typeof value !== 'object') return false;
  const { title, url } = value as Partial<ChatSource>;
  if (typeof title !== 'string' || !title.trim() || typeof url !== 'string' || !/^https:\/\//i.test(url)) return false;
  try {
    const address = new URL(url);
    return Boolean(address.hostname) && !address.username && !address.password;
  } catch { return false; }
}

export async function requestReply(chat: ChatRequest, signal: AbortSignal): Promise<ChatAnswer> {
  const authorization = sessionHeaders();
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authorization },
    body: JSON.stringify(chat),
    signal,
  });
  if (response.status === 401) invalidateSession(authorization.Authorization);
  // 게이트웨이 오류는 앱 서버의 JSON 대신 HTML이나 빈 본문을 보낼 수 있다.
  let body;
  try {
    body = await response.json();
  } catch (error) {
    if (signal.aborted || !(error instanceof SyntaxError)) throw error;
  }
  if (!response.ok) {
    if (typeof body?.error === 'string' && body.error.trim()) {
      const code = response.status === 429 && body.code === 'daily_limit' ? 'daily_limit' : undefined;
      throw new ChatServiceError(body.error, code);
    }
    if (response.status === 504) throw new ChatServiceError('답변이 늦어지고 있어요. 잠시 후 다시 보내 주세요.');
    throw new ChatServiceError('지금은 답변을 받기 어려워요. 잠시 후 다시 보내 주세요.');
  }
  if (typeof body?.reply !== 'string' || !body.reply.trim()) {
    throw new ChatServiceError('답변을 읽지 못했어요. 다시 보내 주세요.');
  }
  if (body.sources !== undefined && !(Array.isArray(body.sources) && body.sources.every(isReplySource))) {
    throw new ChatServiceError('답변의 출처를 확인하지 못했어요. 다시 보내 주세요.');
  }
  return { reply: body.reply, sources: body.sources };
}
