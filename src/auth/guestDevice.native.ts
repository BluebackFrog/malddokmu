import * as SecureStore from 'expo-secure-store';

export const usesDeviceGuest = true;
const storageKey = 'malddokmu.trial.guest.v1';
let token: string | null = null;
let needsRecheck = false;
let lastOperation = Promise.resolve();

// 첫 손님 입장과 첫 로그인이 겹쳐도 설치 하나에 서로 다른 자격을 발급하지 않는다.
function withGuestStorage<T>(operation: () => Promise<T>): Promise<T> {
  const result = lastOperation.then(operation);
  lastOperation = result.then(() => {}, () => {});
  return result;
}

export function deviceGuestHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'X-Malddokmu-Guest': 'native' };
  if (token) headers['X-Malddokmu-Guest-Token'] = token;
  return headers;
}

export function clearCachedDeviceGuest(): void {
  token = null;
  needsRecheck = true;
}

async function loadToken(): Promise<void> {
  if (!token) token = await SecureStore.getItemAsync(storageKey);
}

async function saveToken(issued: unknown): Promise<void> {
  if (typeof issued !== 'string' || !issued.trim()) throw new Error('기기 체험 정보를 확인하지 못했어요. 다시 시도해 주세요.');
  if (issued !== token) {
    await SecureStore.setItemAsync(storageKey, issued, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
    token = issued;
  }
  needsRecheck = false;
}

export function prepareDeviceGuest(recheck = false): Promise<void> {
  return withGuestStorage(async () => {
    await loadToken();
    if (token && !needsRecheck && !recheck) return;
    const response = await fetch('/api/trial/guest', {
      method: 'POST', headers: { ...deviceGuestHeaders(), 'X-Malddokmu-Quota': 'after-turn', 'X-Malddokmu-Sync': 'prepared' }, signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error('손님 대화를 준비하지 못했어요. 잠시 후 다시 시도해 주세요.');
    await saveToken((await response.json()).guestToken);
  });
}

export function completeDeviceGuestLogin<T extends { guestToken?: string }>(
  exchange: (headers: Record<string, string>) => Promise<T>,
): Promise<T> {
  return withGuestStorage(async () => {
    await loadToken();
    const result = await exchange(deviceGuestHeaders());
    if (!token || result.guestToken !== undefined) await saveToken(result.guestToken);
    return result;
  });
}

export async function restoreDeviceGuestSession<T extends { guestToken?: string }>(
  request: (headers: Record<string, string>) => Promise<T | undefined>,
  stillCurrent: () => boolean,
): Promise<T | undefined> {
  const headers = await withGuestStorage(async () => {
    await loadToken();
    return deviceGuestHeaders();
  });
  // 이전 계정의 느린 복원은 새 로그인을 막지 않는다. 먼저 연결된 자격은 보존한다.
  const result = await request(headers);
  if (result) await withGuestStorage(async () => {
    if (!stillCurrent() || token !== (headers['X-Malddokmu-Guest-Token'] ?? null)) return;
    if (!token || result.guestToken !== undefined) await saveToken(result.guestToken);
  });
  return result;
}
