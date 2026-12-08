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

async function turnReceipt(owner: TrialOwner, turn: CompletedTurn) {
  // 음성 재생 권한과 시트 기록용 확인 값을 구분한다.
  return { ...owner, turnId: turn.ledgerId, replyHash: await hash('after-turn:' + turn.digest) };
}

async function recordTurn(owner: TrialOwner, turn: CompletedTurn): Promise<Quota> {
  const receipt = await turnReceipt(owner, turn);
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

// 한 대화를 여러 서버가 동시에 받더라도 시트에는 한 서버만 기록한다.
// 기록 중인 서버가 중단되면 다른 서버가 같은 영수증으로 이어받는다.
const recordingLeaseMs = 8_000;

async function reconcileShared(owner: TrialOwner, key: string, turn: CompletedTurn) {
  const token = crypto.randomUUID();
  let pollMs = 200;
  for (;;) {
    const state = await updateState(key, current => {
      const last = current.last;
      if (!last || last.ledgerId !== turn.ledgerId || last.recorded) return;
      if (last.recording && last.recording.until > Date.now()) return;
      return { ...current, last: { ...last, recording: { token, until: Date.now() + recordingLeaseMs } } };
    });
    const last = state.last;
    if (!last || last.ledgerId !== turn.ledgerId || last.recorded) return;
    if (last.recording?.token === token) break;
    await new Promise(resolve => setTimeout(resolve, pollMs));
    pollMs = Math.min(800, pollMs * 2);
  }

  try {
    const { exhausted } = await recordTurn(owner, turn);
    await updateState(key, current => {
      const last = current.last;
      if (!last || last.ledgerId !== turn.ledgerId || last.recorded) return;
      return { ...current, exhausted, checkedAt: Date.now(), last: { ...last, recording: undefined, recorded: true } };
    });
  } catch (error) {
    await updateState(key, current => {
      const last = current.last;
      if (last?.ledgerId !== turn.ledgerId || last.recording?.token !== token) return;
      return { ...current, last: { ...last, recording: undefined } };
    });
    throw error;
  }
}

const writes = new Map<string, Promise<void>>();
function reconcile(owner: TrialOwner, key: string, turn: CompletedTurn) {
  const existing = writes.get(turn.ledgerId);
  if (existing) return existing;
  const work = reconcileShared(owner, key, turn).finally(() => { writes.delete(turn.ledgerId); });
  writes.set(turn.ledgerId, work);
  return work;
}

export async function prepareGuestQuota(guestHash: string, newlyIssued: boolean) {
  const key = 'guest-' + guestHash;
  const checkedAt = Date.now();
  const snapshot = await readState(key);
  const { value } = snapshot;
  if (value.active || checkedAt - (value.checkedAt ?? 0) < gateAge) return;

  const last = value.last;
  if (!last && !newlyIssued) return; // 이전 앱의 이용분은 첫 전송에서 확인한다.
  if (last && !last.recorded) return reconcile({ guestHash }, key, last);

  // 이미 확정한 영수증을 다시 확인하면 횟수를 차감하지 않고 남은 이용 상태를 알 수 있다.
  // 방금 서버가 발급한 식별자는 아직 한 번도 사용되지 않았다.
  const quota = last
    ? await sheets<Quota>('trial.finish', await turnReceipt({ guestHash }, last))
    : { exhausted: false };
  if (typeof quota.exhausted !== 'boolean') throw new Error('손님 이용 상태를 확인하지 못했어요.');
  await updateState(key, current => {
    if (current.active || current.last?.ledgerId !== last?.ledgerId || current.checkedAt !== value.checkedAt) return;
    return { ...current, checkedAt, exhausted: quota.exhausted };
  }, snapshot);
}

type MemberEntry = { memberId: string; state: 'reserved' | 'exhausted' | 'busy' };

async function enterMemberTurn(reservation: { sessionHash: string; turnId: string; dailyLimit?: number }) {
  const entry = await sheets<MemberEntry>('trial.enter', reservation);
  if (!entry?.memberId || !['reserved', 'exhausted', 'busy'].includes(entry.state)) {
    throw new ApiError(502, '회원 이용 상태를 확인하지 못했어요.');
  }
  if (entry.state === 'exhausted') throw new ApiError(429, '계속 이야기하려면 이용권이 필요해요.', 'payment_required');
  return entry;
}

export async function answerThenReview(owner: TrialOwner, id: string, digestFor: (text: string) => Promise<string>,
  answer: () => Promise<ChatAnswer>, signal: AbortSignal, modelDailyLimit?: number, later: Later = deferTask) {
  signal.throwIfAborted();
  const ledgerId = 'sessionHash' in owner ? id : crypto.randomUUID();
  const reservation = { ...owner, turnId: ledgerId, dailyLimit: modelDailyLimit };
  const entry = 'sessionHash' in reservation ? await enterMemberTurn(reservation) : undefined;
  const key = entry ? 'member-' + await hash(entry.memberId) : await ownerKey(owner);
  let reserved = entry?.state === 'reserved';
  let claimed = false;
  let completed: CompletedTurn;
  let result: ChatAnswer;
  try {
    // 마지막 무료 답변의 기록이 밀렸으면 먼저 확정한 뒤 빈자리를 다시 확인한다.
    const state = await readState(key);
    const pending = state.value.last && !state.value.last.recorded ? state.value.last : undefined;
    if (pending) await reconcile(owner, key, pending);
    if (entry?.state === 'busy' && 'sessionHash' in reservation) {
      // 시트가 '처리 중'을 반환한 직후 직전 답변의 확정이 끝날 수도 있다.
      if (!state.value.last || state.value.last.id === id || (state.value.active && state.value.active.until > Date.now())) throw busy();
      const retry = await enterMemberTurn(reservation);
      if (retry.state !== 'reserved') throw busy();
      reserved = true;
    }
    const next = await updateState(key, current => {
      if (current.active && current.active.until > Date.now()) throw busy();
      if (current.last && (!current.last.recorded || current.last.id === id)) throw busy();
      if ('guestHash' in owner && current.exhausted && Date.now() - (current.checkedAt ?? 0) < gateAge) {
        throw new ApiError(429, '로그인하고 이야기를 이어가세요.', 'login_required');
      }
      return { ...current, active: { id: ledgerId, until: Date.now() + 180_000 } };
    }, pending ? undefined : state);
    claimed = true;
    signal.throwIfAborted();
    if (!reserved && Date.now() - (next.checkedAt ?? 0) >= gateAge) {
      await sheets('trial.reserve', reservation);
      reserved = true;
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
      if (claimed) await updateState(key, current => {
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
