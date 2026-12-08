import { countGraphemes } from 'unicode-segmenter/grapheme';
import { clearCachedDeviceGuest, deviceGuestHeaders, prepareDeviceGuest, usesDeviceGuest } from './auth/guestDevice';
import { invalidateSession, sessionHeaders } from './auth/state';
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

export type TrialGate = 'login_required' | 'payment_required' | 'trial_ended';
export type TurnRequest = { turnId: string; guest: boolean; signal: AbortSignal };
export type TrialReceipt = { voiceTicket: string; exhausted: boolean };

export class ChatServiceError extends Error {
  constructor(message: string, public readonly code?: TrialGate | 'daily_limit' | 'member_session') { super(message); }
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

export function conversationHeaders(guest: boolean): Record<string, string> {
  if (!guest) return sessionHeaders();
  return usesDeviceGuest ? deviceGuestHeaders() : { 'X-Malddokmu-Guest': '1' };
}

let guestReady = false;
let openingGuest: Promise<void> | undefined;

export function prepareGuest(recheck = false): Promise<void> {
  if (usesDeviceGuest) return prepareDeviceGuest(recheck);
  if (openingGuest) return openingGuest;
  if (guestReady && !recheck) return Promise.resolve();
  guestReady = false;

  const signal = AbortSignal.timeout(15000);
  async function openGuestSession() {
    const response = await fetch('/api/trial/guest', { method: 'POST', headers: { ...conversationHeaders(true), 'X-Malddokmu-Quota': 'after-turn', 'X-Malddokmu-Sync': 'prepared' }, signal });
    if (response.status === 409 && (await response.json().catch(() => null))?.code === 'member_session') {
      throw new ChatServiceError('회원 대화방으로 이동해 주세요.', 'member_session');
    }
    if (!response.ok) throw new ChatServiceError('손님 대화를 준비하지 못했어요. 잠시 후 다시 보내 주세요.');
    guestReady = true;
  }

  // 처음 연 탭들이 동시에 서로 다른 손님 쿠키를 받지 않도록 순서대로 준비한다.
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  const opening = locks ? locks.request('malddokmu-guest-session', { signal }, openGuestSession) : openGuestSession();
  openingGuest = opening.finally(() => { openingGuest = undefined; });
  return openingGuest;
}

// 대화방에 들어오면 첫 이용 확인을 시작한다. 전송이 더 빠르면 서버에서 같은 예약을 이어받는다.
export async function warmConversation(guest: boolean, signal: AbortSignal) {
  if (guest) await prepareGuest();
  if (signal.aborted) return;
  await fetch('/api/trial/prepare', { method: 'POST', headers: conversationHeaders(guest), signal });
}

async function requestTurn(path: string, payload: ChatRequest | { friend: FriendId; text: string }, { guest, turnId, signal }: TurnRequest) {
  if (guest) await prepareGuest();
  const headers = conversationHeaders(guest);
  const response = await fetch(path, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json', 'X-Malddokmu-Turn': turnId, 'X-Malddokmu-Quota': 'after-turn', 'X-Malddokmu-Sync': 'prepared' },
    body: JSON.stringify(payload),
    signal,
  });
  if (response.status === 401) {
    if (!guest) invalidateSession(headers.Authorization);
    else if (usesDeviceGuest) clearCachedDeviceGuest();
    else guestReady = false;
  }
  // 게이트웨이 오류는 앱 서버의 JSON 대신 HTML이나 빈 본문을 보낼 수 있다.
  let body;
  try {
    body = await response.json();
  } catch (error) {
    if (signal.aborted || !(error instanceof SyntaxError)) throw error;
  }
  if (!response.ok) {
    if (guest && response.status === 409 && body?.code === 'member_session') {
      guestReady = false;
      throw new ChatServiceError('회원 대화방으로 이동해 주세요.', 'member_session');
    }
    if (typeof body?.error === 'string' && body.error.trim()) {
      const code = response.status === 429 && (body.code === 'login_required' || body.code === 'payment_required' || body.code === 'trial_ended' || body.code === 'daily_limit')
        ? body.code : undefined;
      throw new ChatServiceError(body.error, code);
    }
    if (response.status === 504) throw new ChatServiceError('답변이 늦어지고 있어요. 잠시 후 다시 보내 주세요.');
    throw new ChatServiceError('지금은 답변을 받기 어려워요. 잠시 후 다시 보내 주세요.');
  }
  if (typeof body?.voiceTicket !== 'string' || !body.voiceTicket.trim() || typeof body.exhausted !== 'boolean') {
    throw new ChatServiceError('대화 이용 상태를 확인하지 못했어요. 다시 보내 주세요.');
  }
  return body as TrialReceipt & { reply?: unknown; sources?: unknown };
}

export async function registerLocalReply(friend: FriendId, text: string, request: TurnRequest): Promise<TrialReceipt> {
  const { voiceTicket, exhausted } = await requestTurn('/api/trial/local', { friend, text }, request);
  return { voiceTicket, exhausted };
}

export async function requestReply(chat: ChatRequest, request: TurnRequest): Promise<ChatAnswer & TrialReceipt> {
  const body = await requestTurn('/api/chat', chat, request);
  if (typeof body.reply !== 'string' || !body.reply.trim()) {
    throw new ChatServiceError('답변을 읽지 못했어요. 다시 보내 주세요.');
  }
  if (body.sources !== undefined && !(Array.isArray(body.sources) && body.sources.every(isReplySource))) {
    throw new ChatServiceError('답변의 출처를 확인하지 못했어요. 다시 보내 주세요.');
  }
  return { reply: body.reply, sources: body.sources, voiceTicket: body.voiceTicket, exhausted: body.exhausted };
}
