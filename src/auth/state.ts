import type { Session } from './types';

let current: Session | null = null;
let revision = 0;
const listeners = new Set<() => void>();

export function getSession(): Session | null { return current; }
export function getSessionRevision(): number { return revision; }

export function setSession(session: Session | null): void {
  current = session;
  revision++;
  listeners.forEach(listener => listener());
}

export function subscribeSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function invalidateSession(authorization: string): void {
  // 이전 계정의 늦은 응답이 새로 로그인한 계정을 종료하지 않도록 토큰도 확인한다.
  if (current && !current.user.deleting && authorization === `Bearer ${current.token}`) setSession(null);
}

export function sessionHeaders(userId?: string): { Authorization: string } {
  if (current && current.expiresAt <= Date.now()) setSession(null);
  if (!current || (userId && current.user.id !== userId)) {
    throw new Error('다시 로그인해 주세요.');
  }
  return { Authorization: `Bearer ${current.token}` };
}
