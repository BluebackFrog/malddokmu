// 웹 손님 자격은 브라우저의 HttpOnly 쿠키가 관리한다.
export const usesDeviceGuest = false;

export function deviceGuestHeaders(): Record<string, string> { return {}; }
export async function prepareDeviceGuest(_recheck = false): Promise<void> {}
export function clearCachedDeviceGuest(): void {}

export function completeDeviceGuestLogin<T extends { guestToken?: string }>(
  exchange: (headers: Record<string, string>) => Promise<T>,
): Promise<T> {
  return exchange({});
}

export function restoreDeviceGuestSession<T extends { guestToken?: string }>(
  request: (headers: Record<string, string>) => Promise<T | undefined>,
  stillCurrent: () => boolean,
): Promise<T | undefined> {
  if (!stillCurrent()) return Promise.resolve(undefined);
  return request({});
}
