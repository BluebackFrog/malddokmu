import { sessionHash } from '../../server/auth';
import { apiError, sheets } from '../../server/sheets';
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
  try {
    const digest = await sessionHash(request);
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
      return Response.json({ saved: false }, { status: 415 });
    }
    const field = await request.json().catch(() => null);
    if (!validRecord(field)) return Response.json({ saved: false }, { status: 400 });
    const { id, conversationId, sentAt, friend, topic, mode, status, prompt, reply } = field;
    const row = [id, '', conversationId, sentAt, companionProfiles[friend].name, topic, mode, status, prompt, reply];
    await sheets('history.append', { sessionHash: digest, row });
    return Response.json({ saved: true });
  } catch (error) { return apiError(error); }
}
