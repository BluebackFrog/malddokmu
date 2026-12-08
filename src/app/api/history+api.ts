import { sessionHash } from '../../server/auth';
import { apiError, sheets } from '../../server/sheets';
import { chatTextLength, maxInputLength } from '../../chat';
import { companionProfiles } from '../../companionProfiles';
import { historyBatchLimit, type ConversationRecord, type HistoryOutcome } from '../../history/types';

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
    && typeof r.prompt === 'string' && !!r.prompt.trim() && r.prompt.length <= 1400 && chatTextLength(r.prompt) <= maxInputLength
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
    const batch = field && Object.hasOwn(field, 'records');
    if (batch && (!Array.isArray(field.records) || field.records.length < 1 || field.records.length > historyBatchLimit)) {
      return Response.json({ error: '기록 묶음의 크기를 확인해 주세요.' }, { status: 400 });
    }
    const records: unknown[] = batch ? field.records : [field];
    const rows: string[][] = [];
    const outcomes: HistoryOutcome[] = records.map(record => {
      if (!validRecord(record)) return 'retained';
      const { id, conversationId, sentAt, friend, topic, mode, status, prompt, reply } = record;
      rows.push([id, '', conversationId, sentAt, companionProfiles[friend].name, topic, mode, status, prompt, reply]);
      return 'pending';
    });
    if (rows.length) {
      const result = await sheets<{ saved: boolean; outcomes?: HistoryOutcome[] }>('history.append', {
        sessionHash: digest, row: rows[0], ...(batch ? { rows } : {}),
      });
      if (result.saved !== true) throw new Error('서버 저장을 확인하지 못했어요.');
      // 배포되어 있는 구버전 시트는 row 한 건만 저장한다.
      const confirmed = result.outcomes ?? ['saved'];
      if (!Array.isArray(confirmed) || (result.outcomes !== undefined && confirmed.length !== rows.length)
          || !confirmed.every(outcome => outcome === 'saved' || outcome === 'retained')) {
        throw new Error('서버 저장 결과를 확인하지 못했어요.');
      }
      let index = 0;
      for (let i = 0; i < outcomes.length; i++) {
        if (outcomes[i] === 'pending') outcomes[i] = confirmed[index++] ?? 'pending';
      }
    }
    if (batch) return Response.json({ saved: true, outcomes });
    if (outcomes[0] !== 'saved') return Response.json({ saved: false }, { status: 400 });
    return Response.json({ saved: true });
  } catch (error) { return apiError(error); }
}
