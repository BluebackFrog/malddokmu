import { deferTask } from 'expo-server';
import type { ChatAnswer } from '../chat';
import { hash } from './auth';
import { ApiError, sheets } from './sheets';
import { readState, updateState, type CompletedTurn } from './turnStore';

export type TrialOwner = { guestHash: string } | { sessionHash: string };
type Quota = { exhausted: boolean };
type Later = (work: () => Promise<void>) => void;
const gateAge = 2 * 60_000;
const busy = () => new ApiError(409, '진행 중인 대화가 있어요. 잠시 후 다시 시도해 주세요.');

async function ownerKey(owner: TrialOwner) {
  if ('guestHash' in owner) return 'guest-' + owner.guestHash;
  // 이용량을 완화해도 로그아웃·탈퇴한 회원의 자격은 재사용하지 않는다.
  const { user } = await sheets<{ user: { id: string; deleting?: boolean } }>('auth.session', owner);
  if (user.deleting) throw new ApiError(401, '로그인이 만료됐어요. 다시 로그인해 주세요.');
  return 'member-' + await hash(user.id);
}

function exhaustedError(owner: TrialOwner) {
  return 'guestHash' in owner
    ? new ApiError(429, '카카오로 로그인하고 이야기를 이어가세요.', 'login_required')
    : new ApiError(429, '계속 이야기하려면 이용권이 필요해요.', 'payment_required');
}

async function recordTurn(owner: TrialOwner, turn: CompletedTurn): Promise<Quota> {
  // 새 음성은 아래의 일회용 권한으로 처리한다. 이전 앱의 음성 확인 키와 구분한다.
  const receipt = { ...owner, turnId: turn.ledgerId, replyHash: await hash('after-turn:' + turn.digest) };
  if (!turn.reserved) {
    try {
      const reservation = await sheets<Partial<Quota>>('trial.reserve', receipt);
      if (typeof reservation.exhausted === 'boolean') return { exhausted: reservation.exhausted };
      // 이전 시트 버전은 예약만 생성하므로 아래에서 같은 건을 확정한다.
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      if (error.code === 'login_required' || error.code === 'payment_required') return { exhausted: true };
      // 응답 유실·동시 재시도는 이미 기록된 같은 행을 확인한다.
      if (error.status !== 409) throw error;
    }
  }
  return sheets<Quota>('trial.finish', receipt);
}

const writes = new Map<string, Promise<void>>();
function reconcile(owner: TrialOwner, key: string, turn: CompletedTurn) {
  const existing = writes.get(turn.ledgerId);
  if (existing) return existing;
  const work = (async () => {
    const { exhausted } = await recordTurn(owner, turn);
    await updateState(key, current => {
      if (current.last?.ledgerId !== turn.ledgerId || current.last.recorded) return;
      return { ...current, exhausted, checkedAt: Date.now(), last: { ...current.last, recorded: true } };
    });
  })().finally(() => { writes.delete(turn.ledgerId); });
  writes.set(turn.ledgerId, work);
  return work;
}

export async function answerThenReview(owner: TrialOwner, id: string, digestFor: (text: string) => Promise<string>,
  answer: () => Promise<ChatAnswer>, signal: AbortSignal, modelDailyLimit?: number, later: Later = deferTask) {
  const key = await ownerKey(owner);
  const ledgerId = crypto.randomUUID();
  // 직전 응답의 기록이 밀렸으면 다음 요청에서 같은 기록을 재시도한다.
  const state = await readState(key);
  if (state.value.last && !state.value.last.recorded) await reconcile(owner, key, state.value.last);
  const claimed = await updateState(key, current => {
    if (current.active && current.active.until > Date.now()) throw busy();
    if (current.last && (!current.last.recorded || current.last.id === id)) throw busy();
    if (current.exhausted && Date.now() - (current.checkedAt ?? 0) < gateAge) throw exhaustedError(owner);
    return { ...current, active: { id: ledgerId, until: Date.now() + 180_000 } };
  });
  let reserved = false;
  let completed: CompletedTurn;
  let result: ChatAnswer;
  try {
    signal.throwIfAborted();
    if (Date.now() - (claimed.checkedAt ?? 0) >= gateAge) {
      // 첫 대화·오래 비운 대화방은 기존 누적 사용량을 기준으로 시작한다.
      await sheets('trial.reserve', { ...owner, turnId: ledgerId, dailyLimit: modelDailyLimit });
      reserved = true;
    } else if (modelDailyLimit) {
      await sheets('usage.reserve', { ...owner, service: 'chat', limit: modelDailyLimit });
    }
    signal.throwIfAborted();
    result = await answer();
    signal.throwIfAborted();
    completed = { id, ledgerId, digest: await digestFor(result.reply), at: Date.now(), reserved, recorded: false, voiced: false };
    await updateState(key, current => {
      if (current.active?.id !== ledgerId) throw busy();
      return { ...current, active: undefined, last: completed };
    });
  } catch (error) {
    try {
      if (reserved) await sheets('trial.cancel', { ...owner, turnId: ledgerId });
    } finally {
      await updateState(key, current => {
        if (current.active?.id !== ledgerId) return;
        const blocked = error instanceof ApiError && (error.code === 'login_required' || error.code === 'payment_required');
        return { ...current, active: undefined, ...(blocked ? { exhausted: true, checkedAt: Date.now() } : {}) };
      });
    }
    throw error;
  }

  later(async () => {
    try { await reconcile(owner, key, completed); }
    catch { console.warn('대화 이용 기록을 다음 요청에서 다시 확인합니다.'); }
  });
  // 이번 대사는 끝까지 제공하고 다음 전송에서만 로그인·결제 여부를 안내한다.
  return { ...result, voiceTicket: 'after.' + id, exhausted: false };
}

export async function claimReplyVoice(owner: TrialOwner, id: string, digest: string, limit?: number) {
  const key = await ownerKey(owner);
  await updateState(key, current => {
    const last = current.last;
    if (!last || last.id !== id || last.digest !== digest || last.voiced || Date.now() - last.at > 15 * 60_000) {
      throw new ApiError(409, '읽어 줄 답변을 확인해 주세요.');
    }
    return { ...current, last: { ...last, voiced: true } };
  });
  if (limit) {
    try {
      await sheets('usage.reserve', { ...owner, service: 'tts', limit });
    } catch (error) {
      await updateState(key, current => {
        if (current.last?.id !== id) return;
        return { ...current, last: { ...current.last, voiced: false } };
      });
      throw error;
    }
  }
}
