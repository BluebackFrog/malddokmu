import AsyncStorage from '@react-native-async-storage/async-storage';
import { uuid } from 'expo';
import type { ConversationRecord } from './types';

const deviceKey = 'malddokmu.history.device';
const queuePrefix = 'malddokmu.history.pending.';
const retainedPrefix = 'malddokmu.history.retained.';
type SyncResult = 'saved' | 'retained';
let retainedNoticePending = false;
let device: Promise<string> | undefined;
const unwritten = new Map<string, ConversationRecord>();
let inFlight: Promise<SyncResult> | undefined;
let checkAgain = false;

export const newHistoryId = uuid.v4;

async function deviceToken(): Promise<string> {
  const existing = await AsyncStorage.getItem(deviceKey);
  if (existing) return existing;
  const token = newHistoryId();
  await AsyncStorage.setItem(deviceKey, token);
  return token;
}

async function uploadPending(): Promise<void> {
  const keys = (await AsyncStorage.getAllKeys()).filter(key => key.startsWith(queuePrefix));
  if (!keys.length) return;
  device ??= deviceToken().catch(error => { device = undefined; throw error; });
  const token = await device;
  for (const key of keys) {
    const body = await AsyncStorage.getItem(key);
    if (!body) continue;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const result = await fetch('/api/history', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body, signal: controller.signal,
      });
      if (result.status === 400) {
        // 예전 앱의 형식이 거절되면 원문을 먼저 따로 보관하고, 다음 대화는 계속 보낸다.
        await AsyncStorage.setItem(retainedPrefix + key.slice(queuePrefix.length), body);
        retainedNoticePending = true;
      } else if (!result.ok || (await result.json()).saved !== true) {
        throw new Error('대화 저장 대기 중');
      }
    } finally {
      clearTimeout(timeout);
    }
    await AsyncStorage.removeItem(key);
  }
}

export function hasUnwrittenHistory(): boolean {
  return unwritten.size > 0;
}

async function writeRecord(record: ConversationRecord): Promise<void> {
  try {
    await AsyncStorage.setItem(queuePrefix + record.id, JSON.stringify(record));
    unwritten.delete(record.id);
  } catch (error) {
    // 기기 저장이 실패한 동안만 원문을 메모리에 보관해 앱이 열린 상태에서 다시 시도한다.
    unwritten.set(record.id, record);
    throw error;
  }
}

async function drainQueue(): Promise<SyncResult> {
  try {
    do {
      checkAgain = false;
      for (const record of unwritten.values()) await writeRecord(record);
      await uploadPending();
    } while (checkAgain);
    const result = retainedNoticePending ? 'retained' : 'saved';
    retainedNoticePending = false;
    return result;
  } finally {
    inFlight = undefined;
  }
}

export function syncHistory(): Promise<SyncResult> {
  if (inFlight) {
    // 전송 도중 들어온 기록까지 비운다. 오프라인일 때는 같은 실패를 연달아 반복하지 않는다.
    checkAgain = true;
    return inFlight;
  }
  inFlight = drainQueue();
  return inFlight;
}

export async function saveHistory(record: ConversationRecord): Promise<SyncResult> {
  // 먼저 기기에 남겨 이전 대화의 느린 업로드가 새 기록의 보존을 지연시키지 않도록 한다.
  await writeRecord(record);
  return syncHistory();
}
