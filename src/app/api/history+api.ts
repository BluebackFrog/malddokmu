import { chatTextLength, maxInputLength } from '../../chat';
import { companionProfiles } from '../../companionProfiles';
import type { ConversationRecord } from '../../history/types';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validRecord(value: unknown): value is ConversationRecord {
  if (!value || typeof value !== 'object') return false;
  const r = value as Partial<ConversationRecord>;
  return typeof r.id === 'string' && uuid.test(r.id)
    && typeof r.conversationId === 'string' && uuid.test(r.conversationId)
    && typeof r.sentAt === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(r.sentAt)
    && Number.isFinite(Date.parse(r.sentAt))
    && typeof r.friend === 'string' && Object.hasOwn(companionProfiles, r.friend)
    && ['말동무', '건강정보', '유머', '끝말잇기'].includes(r.topic ?? '')
    && ['일반', '연습'].includes(r.mode ?? '') && ['완료', '오류', '취소'].includes(r.status ?? '')
    && typeof r.prompt === 'string' && !!r.prompt.trim() && chatTextLength(r.prompt) <= maxInputLength
    && typeof r.reply === 'string' && r.reply.length <= 1400
    && (r.status === '완료' ? !!r.reply.trim() : r.reply === '');
}

export async function POST(request: Request): Promise<Response> {
  const auth = request.headers.get('authorization') || '';
  if (!auth.startsWith('Bearer ') || !uuid.test(auth.slice(7))) return Response.json({ saved: false }, { status: 401 });
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
    return Response.json({ saved: false }, { status: 415 });
  }
  const field = await request.json().catch(() => null);
  if (!validRecord(field)) return Response.json({ saved: false }, { status: 400 });
  const url = process.env.CHAT_SHEETS_URL;
  const writer = process.env.CHAT_SHEETS_KEY;
  if (!url || !writer) return Response.json({ saved: false }, { status: 503 });

  // 기기 토큰 원문은 시트로 보내지 않는다. 임의의 추가 필드도 전송하지 않는다.
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(auth.slice(7)));
  const user = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
  const { id, conversationId, sentAt, friend, topic, mode, status, prompt, reply } = field;
  const row = [id, user, conversationId, sentAt, companionProfiles[friend].name, topic, mode, status, prompt, reply];
  try {
    const response = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ writer, row }), signal: AbortSignal.timeout(12000),
    });
    if (response.ok && (await response.json()).saved === true) return Response.json({ saved: true });
  } catch {
    // 원문이나 서버 키를 로그에 포함하지 않는다. 앱은 같은 기록을 다시 보낸다.
  }
  return Response.json({ saved: false }, { status: 502 });
}
