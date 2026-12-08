import { deferTask } from 'expo-server';
import type { ChatAnswer } from '../chat';
import type { TrialOwner } from './afterTurn';
import { hash } from './auth';
import { ApiError, sheets } from './sheets';
import { readState, updateState } from './turnStore';

type Later = (task: () => Promise<void>) => void;
type Slot = { id: string; proof: string; until: number; sessionUntil?: number; member?: string };
type Receipt = { id: string; proof: string; digest?: string; at: number };
export type Preparation = {
  slot?: Slot;
  fetching?: { token: string; until: number };
  active?: { id: string; until: number; slot: Slot };
  receipts?: Receipt[];
  syncing?: { token: string; until: number };
  last?: { id: string; digest: string; at: number; until: number; member?: string; voiced: boolean };
  revoked?: boolean;
};

// 이전 시트 배포는 일반 예약만 지원한다. 배포가 바뀌면 1분 뒤 다시 확인한다.
export class LegacyTrialStore extends Error {}
let retryPreparationAt = 0;
export const supportsPreparedTurns = () => Date.now() >= retryPreparationAt;

const roomKey = (owner: TrialOwner) => 'prepared-' + ('sessionHash' in owner ? owner.sessionHash : owner.guestHash);
const busy = () => new ApiError(409, '진행 중인 대화가 있어요. 잠시 후 다시 시도해 주세요.');
const denied = () => new ApiError(401, '로그인 정보를 다시 확인해 주세요.');
const now = () => Date.now();
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

function change(key: string, edit: (room: Preparation) => Preparation | undefined) {
  return updateState(key, state => {
    const room = edit(state.preparation ?? {});
    return room && { ...state, preparation: room };
  });
}

async function verifyMember(member?: string) {
  if (member && (await readState('closed-account-' + member)).value.preparation?.revoked) throw denied();
}

function inBackground(work: () => Promise<void>, later: Later) {
  later(async () => {
    try { await work(); }
    catch { console.warn('대화 이용 기록은 다음 연결에서 동기화합니다.'); }
  });
}

// 원장에는 무작위 확인값의 해시만 보관한다. 로그아웃 뒤에도 이미 완료된 건만 확정할 수 있다.
async function flush(key: string, waiting?: AbortSignal) {
  const token = crypto.randomUUID();
  let receipts: Receipt[] = [];
  let delay = 120;
  for (;;) {
    waiting?.throwIfAborted();
    const state = await change(key, room => {
      if (!room.receipts?.length || (room.syncing && room.syncing.until > now())) return;
      return { ...room, syncing: { token, until: now() + 20_000 } };
    });
    const room = state.preparation;
    if (room?.syncing?.token === token) {
      receipts = room.receipts?.slice(0, 24) ?? [];
      break;
    }
    if (!waiting || !room?.receipts?.length) return;
    await sleep(delay);
    delay = Math.min(600, 2 * delay);
  }
  try {
    while (receipts.length) {
      await sheets('trial.receipts', { receipts });
      const finished = new Set(receipts.map(entry => entry.id));
      const saved = await change(key, current => {
        const remaining = current.receipts?.filter(entry => !finished.has(entry.id)) ?? [];
        let syncing = current.syncing;
        if (syncing?.token === token) syncing = remaining.length ? { token, until: now() + 20_000 } : undefined;
        return { ...current, receipts: remaining, syncing };
      });
      if (saved.preparation?.syncing?.token !== token) return;
      receipts = saved.preparation.receipts?.slice(0, 24) ?? [];
    }
  } finally {
    await change(key, current => current.syncing?.token === token ? { ...current, syncing: undefined } : undefined);
  }
}

async function prepare(owner: TrialOwner, foreground: boolean): Promise<void> {
  const key = roomKey(owner);
  const token = crypto.randomUUID();
  let poll = 120;
  for (;;) {
    if (!supportsPreparedTurns()) throw new LegacyTrialStore();
    const state = await change(key, current => {
      if (current.revoked) throw denied();
      if (current.slot && current.slot.until > now() + 5000) return;
      if (current.fetching && current.fetching.until > now()) return;
      // 생성 중 서버가 중단돼도 예약은 시트에서 만료된다. 이미 끝난 답변의 영수증은 보존한다.
      const receipts = [...(current.receipts ?? [])];
      if (current.slot) receipts.push({ id: current.slot.id, proof: current.slot.proof, at: now() });
      return { ...current, receipts, slot: undefined, fetching: { token, until: now() + 18_000 } };
    });
    const room = state.preparation!;
    if (room.slot && room.slot.until > now() + 5000) return;
    if (room.fetching?.token === token) break;
    if (!foreground) return;
    await sleep(poll);
    poll = Math.min(600, 2 * poll);
  }
  const id = crypto.randomUUID(), proof = crypto.randomUUID();
  try {
    const result = await sheets<{ ok: boolean; ready?: boolean; until?: number; sessionUntil?: number; memberId?: string }>('trial.reserve', {
      ...owner, turnId: id, proofHash: await hash(proof), prepareNext: true, foreground,
    });
    if (result.ok && result.ready === undefined) {
      await sheets('trial.cancel', { ...owner, turnId: id });
      retryPreparationAt = now() + 60_000;
      throw new LegacyTrialStore();
    }
    if (!result.ready) {
      if (foreground) throw busy();
      return;
    }
    if (!result.until || ('sessionHash' in owner && !result.memberId)) throw denied();
    const slot = { id, proof, until: result.until, sessionUntil: result.sessionUntil, member: result.memberId && await hash(result.memberId) };
    await change(key, current => {
      if (current.fetching?.token !== token || current.revoked) {
        return { ...current, receipts: [...(current.receipts ?? []), { id, proof, at: now() }] };
      }
      return { ...current, slot, fetching: undefined };
    });
  } finally {
    await change(key, current => current.fetching?.token === token ? { ...current, fetching: undefined } : undefined);
  }
}

export function warmTurn(owner: TrialOwner, later: Later = deferTask) {
  inBackground(() => flush(roomKey(owner)), later);
  inBackground(() => prepare(owner, false), later);
}

export async function preparedAnswer(owner: TrialOwner, id: string, digestFor: (text: string) => Promise<string>,
  answer: () => Promise<ChatAnswer>, signal: AbortSignal, later: Later = deferTask) {
  const key = roomKey(owner);
  signal.throwIfAborted();
  const acquire = () => change(key, room => {
    if (room.revoked) throw denied();
    if ((room.active && room.active.until > now()) || room.last?.id === id) throw busy();
    if (!room.slot || room.slot.until <= now() + 5000) return;
    const receipts = [...(room.receipts ?? [])];
    if (room.active) receipts.push({ id: room.active.slot.id, proof: room.active.slot.proof, at: now() });
    return { ...room, receipts, slot: undefined, active: { id, until: Math.min(room.slot.sessionUntil ?? Infinity, now() + 180_000), slot: room.slot } };
  });
  let state = await acquire();
  if (state.preparation?.active?.id !== id || state.preparation.active.until <= now()) {
    try { await prepare(owner, true); }
    catch (error) {
      // 마지막 자리가 직전 영수증의 기록을 기다릴 때만 동기화 후 다시 확인한다.
      if (!(error instanceof ApiError && error.status === 409) || !(await readState(key)).value.preparation?.receipts?.length) throw error;
      await flush(key, signal);
      await prepare(owner, true);
    }
    state = await acquire();
  }
  const active = state.preparation?.active;
  if (!active || active.id !== id || active.until <= now()) throw busy();
  const { slot } = active;
  try {
    await verifyMember(slot.member);
    signal.throwIfAborted();
    // 다음 자리 확인과 AI 응답 생성은 독립적이다. 준비가 늦어도 이번 응답은 즉시 반환한다.
    const nextSlot = prepare(owner, false).catch(() => { console.warn('다음 대화에서 이용 상태를 다시 확인합니다.'); });
    later(() => nextSlot);
    const result = await answer();
    signal.throwIfAborted();
    const digest = await digestFor(result.reply), at = now();
    await change(key, room => {
      if (room.revoked || room.active?.id !== id || at > active.until) throw busy();
      return { ...room, active: undefined, last: { id, digest, at, member: slot.member, until: Math.min(slot.sessionUntil ?? Infinity, at + 15 * 60_000), voiced: false },
        receipts: [...(room.receipts ?? []), { id: slot.id, proof: slot.proof, digest, at }] };
    });
    inBackground(() => flush(key), later);
    return { ...result, voiceTicket: 'ready.' + id, exhausted: false };
  } catch (error) {
    await change(key, room => room.active?.id === id ? { ...room, active: undefined,
      receipts: [...(room.receipts ?? []), { id: slot.id, proof: slot.proof, at: now() }] } : undefined);
    inBackground(() => flush(key), later);
    throw error;
  }
}

export async function preparedVoice(owner: TrialOwner, id: string, digest: string) {
  const key = roomKey(owner);
  const snapshot = await readState(key);
  const observed = snapshot.value.preparation;
  if (observed?.revoked) throw denied();
  await verifyMember(observed?.last?.member);
  await updateState(key, current => {
    const room = current.preparation ?? {};
    if (room.revoked) throw denied();
    const last = room.last;
    if (!last || last.id !== id || last.digest !== digest || last.voiced || last.until <= now() || now() - last.at > 15 * 60_000)
      throw new ApiError(409, '읽어 줄 답변을 확인해 주세요.');
    return { ...current, preparation: { ...room, last: { ...last, voiced: true } } };
  }, snapshot);
}

export async function discardPreparation(owner: TrialOwner, revoke: boolean, later: Later = deferTask) {
  const key = roomKey(owner);
  const state = await change(key, room => {
    if (!revoke && !room.slot && !room.fetching && !room.active && !room.last) return;
    const receipts = [...(room.receipts ?? [])];
    for (const slot of [room.slot, room.active?.slot]) if (slot) receipts.push({ id: slot.id, proof: slot.proof, at: now() });
    return { revoked: revoke, receipts };
  });
  if (state.preparation?.receipts?.length) inBackground(() => flush(key), later);
}

export async function closePreparedAccount(memberId: string) {
  await change('closed-account-' + await hash(memberId), () => ({ revoked: true }));
}
