import AsyncStorage from '@react-native-async-storage/async-storage';
import { uuid } from 'expo';
import { getSession, invalidateSession, sessionHeaders } from '../auth/state';
import type { ConversationRecord } from './types';

const queuePrefix = 'malddokmu.history.pending.';
const retainedPrefix = 'malddokmu.history.retained.';
type SyncResult = 'saved' | 'retained';
type Queue = { unwritten: Map<string, ConversationRecord>; inFlight?: Promise<SyncResult>; again: boolean; retained: boolean };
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
    queue = { unwritten: new Map(), again: false, retained: false };
    queues.set(userId, queue);
  }
  return queue;
}

async function uploadPending(userId: string, queue: Queue): Promise<void> {
  const prefix = `${queuePrefix}${userId}.`;
  const keys = (await AsyncStorage.getAllKeys()).filter(key => key.startsWith(prefix));
  for (const key of keys) {
    const body = await AsyncStorage.getItem(key);
    if (!body) continue;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const authorization = sessionHeaders(userId);
      const result = await fetch('/api/history', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...authorization }, body, signal: controller.signal,
      });
      if (result.status === 401) invalidateSession(authorization.Authorization);
      if (result.status === 400) {
        await AsyncStorage.setItem(retainedPrefix + key.slice(queuePrefix.length), body);
        queue.retained = true;
      } else if (!result.ok || (await result.json()).saved !== true) throw new Error('대화 저장 대기 중');
    } finally { clearTimeout(timeout); }
    await AsyncStorage.removeItem(key);
  }
}

export function hasUnwrittenHistory(userId?: string): boolean {
  return queueFor(owner(userId)).unwritten.size > 0;
}

async function writeRecord(record: ConversationRecord, userId: string, queue: Queue): Promise<void> {
  if (deletedOwners.has(userId)) throw new Error('탈퇴한 계정의 기록은 저장하지 않아요.');
  const key = `${queuePrefix}${userId}.${record.id}`;
  try {
    await AsyncStorage.setItem(key, JSON.stringify(record));
    // 이미 시작된 저장도 탈퇴 뒤에 끝날 수 있다. 뒤늦은 취소 기록이 남지 않도록 지운다.
    if (deletedOwners.has(userId)) {
      await AsyncStorage.removeItem(key);
      throw new Error('탈퇴한 계정의 기록은 저장하지 않아요.');
    }
    queue.unwritten.delete(record.id);
  } catch (error) {
    if (!deletedOwners.has(userId)) queue.unwritten.set(record.id, record);
    throw error;
  }
}

async function drainQueue(userId: string, queue: Queue): Promise<SyncResult> {
  try {
    do {
      queue.again = false;
      for (const record of queue.unwritten.values()) await writeRecord(record, userId, queue);
      await uploadPending(userId, queue);
    } while (queue.again);
    const result = queue.retained ? 'retained' : 'saved';
    queue.retained = false;
    return result;
  } finally { queue.inFlight = undefined; }
}

export function syncHistory(userId?: string): Promise<SyncResult> {
  const id = owner(userId);
  const queue = queueFor(id);
  if (queue.inFlight) { queue.again = true; return queue.inFlight; }
  queue.inFlight = drainQueue(id, queue);
  return queue.inFlight;
}

export async function saveHistory(record: ConversationRecord, userId?: string): Promise<SyncResult> {
  const id = owner(userId);
  await writeRecord(record, id, queueFor(id));
  return syncHistory(id);
}

export async function clearHistory(userId: string): Promise<void> {
  deletedOwners.add(userId);
  const queue = queues.get(userId);
  await queue?.inFlight?.catch(() => {});
  queues.delete(userId);
  const prefixes = [queuePrefix, retainedPrefix].map(prefix => `${prefix}${userId}.`);
  const keys = (await AsyncStorage.getAllKeys()).filter(key => prefixes.some(prefix => key.startsWith(prefix)));
  for (const key of keys) await AsyncStorage.removeItem(key);
}
