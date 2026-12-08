import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';
import { clearConversation } from '../conversationStorage';
import { clearHistory } from '../history/device';
import { completeDeviceGuestLogin, restoreDeviceGuestSession } from './guestDevice';
import { getSession, getSessionRevision, sessionHeaders, setSession } from './state';
import type { LoginProvider, Member, Session } from './types';

const sessionKey = 'malddokmu.auth.session.v1';
const pendingKey = 'malddokmu.auth.pending.v1';
const returnUrl = 'malddokmu://auth';

export class RetryableAuthError extends Error {}

async function read(key: string): Promise<string | null> {
  if (Platform.OS === 'web') return typeof window === 'undefined' ? null : window.sessionStorage.getItem(key);
  return SecureStore.getItemAsync(key);
}

async function write(key: string, value: string | null): Promise<void> {
  if (Platform.OS === 'web') {
    if (value === null) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, value);
  } else if (value === null) await SecureStore.deleteItemAsync(key);
  else await SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
}

async function fetchAuth(path: string, init: RequestInit, timeout = 25000) {
  try {
    return await fetch(`/api/auth/${path}`, { ...init, signal: AbortSignal.timeout(timeout) });
  } catch {
    throw new RetryableAuthError('서버에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.');
  }
}

async function authRequest(path: string, init: RequestInit = {}) {
  const response = await fetchAuth(path, init);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof body?.error === 'string' && body.error.trim() ? body.error : '로그인 서버에 연결하지 못했어요.';
    if (response.status >= 500 || response.status === 408 || response.status === 429) throw new RetryableAuthError(message);
    throw new Error(message);
  }
  return body;
}

function post(body: unknown): RequestInit {
  return { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

let lastSessionWrite = Promise.resolve();

function persistSession(session: Session | null, stillCurrent?: () => boolean): Promise<boolean> {
  // 보안 저장소 쓰기와 화면의 계정 전환을 같은 순서로 마친다.
  const update = lastSessionWrite.then(async () => {
    if (stillCurrent && !stillCurrent()) return false;
    await write(sessionKey, session && JSON.stringify(session));
    if (stillCurrent && !stillCurrent()) {
      // 저장 중 다른 요청의 401로 세션이 만료됐을 수 있다.
      const current = getSession();
      await write(sessionKey, current && JSON.stringify(current));
      return false;
    }
    setSession(session);
    return true;
  });
  lastSessionWrite = update.then(() => {}, () => {});
  return update;
}

async function acceptSession(session: Session, stillCurrent?: () => boolean): Promise<void> {
  if (!session.user?.id || !session.token || !Number.isFinite(session.expiresAt)) throw new Error('로그인 응답을 확인하지 못했어요.');
  await persistSession(session, stillCurrent);
}

async function restoreWebSession(stillCurrent: () => boolean): Promise<void> {
  const response = await fetchAuth('session', { headers: { 'X-Malddokmu-Browser': '1' } }, 15000);
  if (!stillCurrent()) return;
  if (response.status === 204 || response.status === 401) { await persistSession(null, stillCurrent); return; }
  if (!response.ok) throw new RetryableAuthError('로그인 상태를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.');
  await acceptSession(await response.json(), stillCurrent);
}

export async function restoreSession(): Promise<void> {
  const revision = getSessionRevision();
  const stillCurrent = () => getSessionRevision() === revision;
  const saved = await read(sessionKey);
  if (Platform.OS === 'web' && !saved && stillCurrent()) return restoreWebSession(stillCurrent);
  if (!saved || !stillCurrent()) return;
  let session: Session;
  try { session = JSON.parse(saved); } catch { await persistSession(null, stillCurrent); return; }
  if (!session?.token || !session.user?.id || !Number.isFinite(session.expiresAt) || session.expiresAt <= Date.now()) {
    await persistSession(null, stillCurrent);
    return;
  }
  // 확인한 탈퇴 요청은 재실행할 수 있다. 서버는 이미 끝난 삭제도 같은 세션으로 확인한다.
  if (session.user.deleting) {
    setSession(session);
    return;
  }
  // 웹에서는 다른 탭에서 바꾼 계정까지 현재 브라우저 쿠키로 확인한다.
  if (Platform.OS === 'web' && session.token.startsWith('web-')) return restoreWebSession(stillCurrent);
  try {
    const restored = await restoreDeviceGuestSession(async guestHeaders => {
      const headers = { Authorization: `Bearer ${session.token}`, ...guestHeaders };
      const response = await fetchAuth('session', { headers }, 15000);
      if (!stillCurrent()) return;
      if (response.status === 401) { await persistSession(null, stillCurrent); return; }
      if (!response.ok) throw new Error('로그인 상태를 확인하지 못했어요. 연결을 확인하고 다시 시도해 주세요.');
      return await response.json() as { user: Member; guestToken?: string };
    }, stillCurrent);
    if (restored) await acceptSession({ ...session, user: restored.user }, stillCurrent);
  } catch (error) {
    if (stillCurrent()) throw error;
  }
}

async function completeSession(body: Record<string, string>): Promise<void> {
  const init = post(body);
  if (Platform.OS === 'web') {
    init.headers = { ...init.headers, 'X-Malddokmu-Browser': '1' };
    await acceptSession(await authRequest('complete', init));
    return;
  }
  const { user, token, expiresAt } = await completeDeviceGuestLogin(headers =>
    authRequest('complete', { ...init, headers: { ...init.headers, ...headers } }));
  await acceptSession({ user, token, expiresAt });
}

async function exchangeBrowserTicket(ticket: string): Promise<void> {
  const saved = await read(pendingKey);
  if (!saved) {
    if (getSession()) return;
    throw new Error('로그인을 다시 시작해 주세요.');
  }
  let verifier: string | undefined;
  try { verifier = JSON.parse(saved)?.verifier; } catch { /* 이전에 저장이 중단된 로그인 요청 */ }
  if (typeof verifier !== 'string' || !verifier) {
    await write(pendingKey, null);
    throw new Error('로그인을 다시 시작해 주세요.');
  }
  await completeSession({ ticket, verifier });
  await write(pendingKey, null);
}

let exchanging: { ticket: string; result: Promise<void> } | undefined;

export function finishBrowserLogin(ticket: string | null): Promise<void> {
  if (!ticket) return write(pendingKey, null);
  // Android는 브라우저와 복귀 화면 양쪽에 같은 1회용 티켓을 전달할 수 있다.
  if (exchanging?.ticket === ticket) return exchanging.result;
  if (exchanging) return Promise.reject(new Error('이미 다른 로그인 요청을 확인하고 있어요.'));
  const result = exchangeBrowserTicket(ticket).finally(() => { exchanging = undefined; });
  exchanging = { ticket, result };
  return result;
}

export async function signIn(provider: LoginProvider, consentMemberId?: string): Promise<void> {
  const verifier = Array.from(Crypto.getRandomBytes(32), byte => byte.toString(16).padStart(2, '0')).join('');
  const challenge = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier);
  const init = post({ provider, platform: Platform.OS, challenge, ...(consentMemberId ? { seniorConsent: true } : {}) });
  if (consentMemberId) init.headers = { ...init.headers, ...sessionHeaders(consentMemberId) };
  const start = await authRequest('start', init);
  try {
    if (Platform.OS === 'web') {
      if (!start.url) throw new Error('로그인 주소를 확인하지 못했어요. 다시 시도해 주세요.');
      await write(pendingKey, JSON.stringify({ verifier }));
      window.location.assign(start.url);
      return;
    }
    if (provider === 'kakao' && !consentMemberId) {
      const Kakao = await import('@react-native-seoul/kakao-login');
      const token = await Kakao.login();
      await completeSession({ state: start.state, verifier, accessToken: token.accessToken });
    } else if (provider === 'apple' && Platform.OS === 'ios') {
      if (!await AppleAuthentication.isAvailableAsync()) throw new Error('이 기기에서는 Apple 로그인을 사용할 수 없어요. 카카오 로그인을 이용해 주세요.');
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME], nonce: start.nonce, state: start.state,
      });
      if (credential.state !== start.state || !credential.authorizationCode) throw new Error('Apple 로그인 요청을 확인하지 못했어요.');
      const name = credential.fullName ? AppleAuthentication.formatFullName(credential.fullName) : '';
      await completeSession({ state: start.state, verifier, code: credential.authorizationCode, name });
    } else {
      await write(pendingKey, JSON.stringify({ verifier }));
      const result = await WebBrowser.openAuthSessionAsync(start.url, returnUrl);
      if (result.type === 'success') {
        const params = new URL(result.url).searchParams;
        await finishBrowserLogin(params.get('ticket'));
        if (params.has('failed')) {
          throw new Error(consentMemberId ? '카카오에서 동의 정보를 확인하지 못했어요. 기존 계정으로 계속 이용할 수 있어요.'
            : '로그인을 완료하지 못했어요. 다시 시도해 주세요.');
        }
      } else if (result.type !== 'dismiss') {
        // Android에서는 브라우저가 먼저 닫히고 복귀 링크가 나중에 도착할 수도 있다.
        await write(pendingKey, null);
      }
    }
  } catch (error) {
    const code = (error as { code?: string }).code ?? '';
    if (['ERR_REQUEST_CANCELED', 'E_CANCELLED_OPERATION', 'E_CANCELED_OPERATION', 'E_CANCELLED'].includes(code)) return;
    throw error;
  }
}

export async function signOut(): Promise<void> {
  const headers = sessionHeaders();
  const session = getSession();
  await authRequest('session', { method: 'POST', headers });
  await persistSession(null, () => getSession()?.token === session?.token);
}

const deletions = new Map<string, Promise<void>>();

export function getPendingDeletion() {
  const session = getSession();
  return session ? deletions.get(session.user.id) : undefined;
}

async function deleteAccount(session: Session): Promise<void> {
  const headers = sessionHeaders(session.user.id);
  const stillCurrent = () => getSession()?.token === session.token;
  const deleting = { ...session, user: { ...session.user, deleting: true } };
  if (!await persistSession(deleting, stillCurrent)) throw new Error('계정이 바뀌었어요. 탈퇴할 계정을 다시 확인해 주세요.');
  await authRequest('session', { method: 'DELETE', headers });
  // 업로드가 끝나기 전에 저장소를 지우면 늦은 응답이 기록을 다시 남길 수 있다.
  await clearHistory(session.user.id);
  await clearConversation(session.user.id);
  await persistSession(null, stillCurrent);
}

export function closeAccount(): Promise<void> {
  const session = getSession();
  if (!session) return Promise.reject(new Error('먼저 로그인해 주세요.'));
  const id = session.user.id;
  const pending = deletions.get(id);
  if (pending) return pending;
  const deletion = deleteAccount(session).finally(() => { deletions.delete(id); });
  deletions.set(id, deletion);
  return deletion;
}
