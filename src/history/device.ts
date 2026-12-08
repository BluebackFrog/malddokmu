import AsyncStorage from '@react-native-async-storage/async-storage';
import { uuid } from 'expo';
import { getSession, invalidateSession, sessionHeaders } from '../auth/state';
import { historyBatchLimit, type ConversationRecord, type HistoryOutcome } from './types';

const queuePrefix = 'malddokmu.history.pending.';
const retainedPrefix = 'malddokmu.history.retained.';
type SyncResult = { more: boolean; retained: boolean };
type Queue = { unwritten: Map<string, ConversationRecord>; inFlight?: Promise<SyncResult> };
const queues = new Map<string, Queue>();
const deletedOwners = new Set<string>();
export const newHistoryId = uuid.v4;

function owner(userId?: string): string {
  const id = userId ?? getSession()?.user.id;
  if (!id) throw new Error('기록을 저장하려면 로그인해 주세요.');
  return id;
}

function queueFor(userId: string): Queue {
  let queue = queues.get(userId);
  if (!queue) {
    queue = { unwritten: new Map() };
    queues.set(userId, queue);
  }
  return queue;
}

export function hasUnwrittenHistory(userId?: string): boolean {
  return queueFor(owner(userId)).unwritten.size > 0;
}

export async function saveHistory(record: ConversationRecord, userId?: string): Promise<void> {
  const id = owner(userId);
  if (deletedOwners.has(id)) throw new Error('탈퇴한 계정의 기록은 저장하지 않아요.');
  const key = `${queuePrefix}${id}.${record.id}`;
  const queue = queueFor(id);
  queue.unwritten.set(record.id, record);
  await AsyncStorage.setItem(key, JSON.stringify(record));
  if (deletedOwners.has(id)) {
    await AsyncStorage.removeItem(key);
    throw new Error('탈퇴한 계정의 기록은 저장하지 않아요.');
  }
  queue.unwritten.delete(record.id);
}

async function upload(userId: string, records: ConversationRecord[]): Promise<HistoryOutcome[]> {
  const authorization = sessionHeaders(userId);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch('/api/history', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...authorization }, signal: controller.signal,
      body: JSON.stringify({ ...records[0], records }),
    });
    if (response.status === 401) invalidateSession(authorization.Authorization);
    const result = await response.json();
    // 이전 API는 최상위의 첫 레코드만 검사·저장한다. 나머지는 다음 차례에 보낸다.
    if (response.status === 400 && result.saved === false) return ['retained'];
    if (!response.ok || result.saved !== true) throw new Error('대화 저장 대기 중');
    if (result.outcomes === undefined) return ['saved'];
    if (!Array.isArray(result.outcomes) || result.outcomes.length !== records.length
        || !result.outcomes.every((state: unknown) => state === 'saved' || state === 'retained' || state === 'pending')) {
      throw new Error('대화 저장 결과를 확인하지 못했어요.');
    }
    return result.outcomes;
  } finally { clearTimeout(timeout); }
}

async function flushBatch(userId: string, queue: Queue): Promise<SyncResult> {
  for (const record of [...queue.unwritten.values()]) await saveHistory(record, userId);
  const prefix = `${queuePrefix}${userId}.`;
  const keys = (await AsyncStorage.getAllKeys()).filter(key => key.startsWith(prefix));
  const batch = await AsyncStorage.multiGet(keys.slice(0, historyBatchLimit));
  const entries = batch.filter((entry): entry is [string, string] => entry[1] !== null);
  if (!entries.length) return { more: keys.length > batch.length, retained: false };
  const records = entries.map(([, body]) => {
    try { return JSON.parse(body); } catch { return null; }
  });
  const outcomes = await upload(userId, records);
  let retained = false;
  const confirmed = [];
  for (const [index, outcome] of outcomes.entries()) {
    const [key, body] = entries[index];
    if (outcome === 'pending') continue;
    if (outcome === 'retained') {
      await AsyncStorage.setItem(retainedPrefix + key.slice(queuePrefix.length), body);
      retained = true;
    }
    confirmed.push(key);
  }
  await AsyncStorage.multiRemove(confirmed);
  return { more: keys.length > batch.length || confirmed.length < entries.length, retained };
}

export function syncHistory(userId?: string): Promise<SyncResult> {
  const id = owner(userId);
  const queue = queueFor(id);
  if (!queue.inFlight) {
    queue.inFlight = flushBatch(id, queue).finally(() => { queue.inFlight = undefined; });
  }
  return queue.inFlight;
}

export async function clearHistory(userId: string): Promise<void> {
  deletedOwners.add(userId);
  await queues.get(userId)?.inFlight?.catch(() => {});
  queues.delete(userId);
  const prefixes = [queuePrefix, retainedPrefix].map(prefix => `${prefix}${userId}.`);
  const keys = (await AsyncStorage.getAllKeys()).filter(key => prefixes.some(prefix => key.startsWith(prefix)));
  await AsyncStorage.multiRemove(keys);
}
