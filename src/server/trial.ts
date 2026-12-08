import { isFreeBeta, trialEndedMessage } from '../serviceMode';
import type { ChatAnswer } from '../chat';
import type { FriendId } from '../conversation';
import { answerThenReview, claimReplyVoice, type TrialOwner } from './afterTurn';
import { hash, sessionHash } from './auth';
import { guestIdentity, requireGuestRequest } from './guest';
import { ApiError, sheets } from './sheets';
import { PaidTurn, paidVoice, walletWrite } from './paidUsage';
import { LegacyTrialStore, preparedAnswer, preparedVoice, supportsPreparedTurns, warmTurn } from './preparedTurn';

type Owner = TrialOwner;

// 일일 결제·사용 한도가 있는 환경은 기존 원장 검사로 처리한다.
function canPrepare() {
  return isFreeBeta() && supportsPreparedTurns() && !process.env.CHAT_DAILY_LIMIT?.trim() && !process.env.TTS_DAILY_LIMIT?.trim();
}

export async function prepareConversation(request: Request) {
  if (canPrepare()) warmTurn(await trialOwner(request));
}

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

export async function trialOwner(request: Request): Promise<Owner> {
  if (request.headers.has('Authorization') || !request.headers.has('X-Malddokmu-Guest')) {
    return { sessionHash: await sessionHash(request) };
  }
  await requireGuestRequest(request);
  const guestHash = await guestIdentity(request);
  if (!guestHash) throw new ApiError(401, '손님 대화방을 다시 열어 주세요.');
  return { guestHash };
}

function dailyLimit(owner: Owner, service?: 'chat' | 'tts') {
  if (!service || !('sessionHash' in owner)) return;
  const value = (service === 'chat' ? process.env.CHAT_DAILY_LIMIT : process.env.TTS_DAILY_LIMIT)?.trim();
  if (!value) return;
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new ApiError(503, '대화 서비스 설정을 확인하고 있어요.');
  }
  return Number(value);
}

function replyHash(friend: FriendId, text: string) {
  return hash(JSON.stringify([friend, text]));
}

type PreparedTurn = { friend: FriendId; usesModel: boolean; answer: (meter?: PaidTurn) => Promise<ChatAnswer> };

export async function completeTurn(request: Request, prepare: () => Promise<PreparedTurn>) {
  const owner = await trialOwner(request);
  const turnId = request.headers.get('X-Malddokmu-Turn') ?? crypto.randomUUID();
  if (!uuid.test(turnId)) throw new ApiError(400, '대화 요청을 확인해 주세요.');
  const { friend, usesModel, answer } = await prepare();
  try {
    if (request.headers.get('X-Malddokmu-Sync') === 'prepared' && canPrepare()) {
      try { return await preparedAnswer(owner, turnId, text => replyHash(friend, text), answer, request.signal); }
      catch (error) { if (!(error instanceof LegacyTrialStore)) throw error; }
    }
    if (request.headers.get('X-Malddokmu-Quota') === 'after-turn') {
      return await answerThenReview(owner, turnId, text => replyHash(friend, text), answer, request.signal,
        dailyLimit(owner, usesModel ? 'chat' : undefined));
    }
    return await legacyTurn(owner, turnId, friend, usesModel, answer, request.signal);
  } catch (error) {
    if (!('sessionHash' in owner) || !(error instanceof ApiError) || error.code !== 'payment_required') throw error;
    if (isFreeBeta()) throw new ApiError(429, trialEndedMessage, 'trial_ended');
    return completePaidTurn(owner, turnId, friend, usesModel, answer, request.signal);
  }
}

async function completePaidTurn(owner: { sessionHash: string }, turnId: string, friend: FriendId, usesModel: boolean,
  answer: PreparedTurn['answer'], signal: AbortSignal) {
  signal.throwIfAborted();
  const turn = { ...owner, turnId };
  const limit = dailyLimit(owner, usesModel ? 'chat' : undefined);
  await walletWrite('wallet.open', { ...turn, operationId: crypto.randomUUID() });
  const result = await answer(new PaidTurn(owner, turnId, limit));
  signal.throwIfAborted();
  await walletWrite('wallet.reply', { ...turn, replyHash: await replyHash(friend, result.reply) });
  return { ...result, voiceTicket: 'paid.' + turnId, exhausted: false };
}

async function legacyTurn(owner: Owner, turnId: string, friend: FriendId, usesModel: boolean,
  answer: () => Promise<ChatAnswer>, signal: AbortSignal) {
  const turn = { ...owner, turnId };
  signal.throwIfAborted();
  if (!usesModel) {
    const result = await answer();
    signal.throwIfAborted();
    const receipt = { ...turn, replyHash: await replyHash(friend, result.reply) };
    const reserved = await sheets<{ exhausted?: boolean }>('trial.reserve', receipt);
    // 이전 저장소는 예약만 생성한다. 그 경우에만 같은 답변을 한 번 더 확정한다.
    const exhausted = reserved.exhausted ?? (await sheets<{ exhausted: boolean }>('trial.finish', receipt)).exhausted;
    return { ...result, voiceTicket: turnId, exhausted };
  }

  await sheets('trial.reserve', { ...turn, dailyLimit: dailyLimit(owner, 'chat') });

  let result: ChatAnswer;
  try {
    signal.throwIfAborted();
    result = await answer();
    signal.throwIfAborted();
  } catch (error) {
    // 모델 실패·취소는 체험을 소비하지 않는다. 서버가 중단된 경우 예약은 저장소에서 만료된다.
    await sheets('trial.cancel', turn);
    throw error;
  }
  const { exhausted } = await sheets<{ exhausted: boolean }>('trial.finish', {
    ...turn, replyHash: await replyHash(friend, result.reply),
  });
  return { ...result, voiceTicket: turnId, exhausted };
}

export async function authorizeVoice(owner: Owner, friend: FriendId, text: string, ticket: unknown) {
  if (typeof ticket === 'string' && ticket.startsWith('ready.')) {
    const id = ticket.slice(6);
    if (!uuid.test(id)) throw new ApiError(400, '읽어 줄 답변을 확인해 주세요.');
    await preparedVoice(owner, id, await replyHash(friend, text));
    const limit = dailyLimit(owner, 'tts');
    if (limit) await sheets('usage.reserve', { ...owner, service: 'tts', limit });
    return;
  }
  if (typeof ticket === 'string' && ticket.startsWith('paid.')) {
    if (isFreeBeta()) throw new ApiError(429, trialEndedMessage, 'trial_ended');
    const turnId = ticket.slice(5);
    if (!('sessionHash' in owner) || !uuid.test(turnId)) throw new ApiError(400, '읽어 줄 답변을 확인해 주세요.');
    return paidVoice(owner, turnId, await replyHash(friend, text), text, dailyLimit(owner, 'tts'));
  }
  if (typeof ticket === 'string' && ticket.startsWith('after.')) {
    const turnId = ticket.slice(6);
    if (!uuid.test(turnId)) throw new ApiError(400, '읽어 줄 답변을 확인해 주세요.');
    return claimReplyVoice(owner, turnId, await replyHash(friend, text), dailyLimit(owner, 'tts'));
  }
  // 이전 회원 앱은 티켓 없이 방금 받은 답변을 보낸다. 원장에서 같은 회원·내용의 미사용 음성만 찾는다.
  if (ticket !== undefined || 'guestHash' in owner) {
    if (typeof ticket !== 'string' || !uuid.test(ticket)) throw new ApiError(400, '읽어 줄 답변을 확인해 주세요.');
  }
  const digest = await replyHash(friend, text);
  try {
    await sheets('trial.voice', { ...owner, turnId: ticket, replyHash: digest, dailyLimit: dailyLimit(owner, 'tts') });
  } catch (error) {
    if (isFreeBeta() || ticket !== undefined || !('sessionHash' in owner) || !(error instanceof ApiError) || error.status !== 409) throw error;
    const { turnId } = await sheets<{ turnId: string }>('wallet.voiceTicket', { ...owner, replyHash: digest });
    return paidVoice(owner, turnId, digest, text, dailyLimit(owner, 'tts'));
  }
}
