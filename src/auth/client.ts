import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';
import { clearConversation } from '../conversationStorage';
import { clearHistory } from '../history/device';
import { getSession, sessionHeaders, setSession } from './state';
import type { LoginProvider, Session } from './types';

const sessionKey = 'malddokmu.auth.session.v1';
const pendingKey = 'malddokmu.auth.pending.v1';
const returnUrl = 'malddokmu://auth';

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

async function authRequest(path: string, init: RequestInit = {}) {
  const response = await fetch(`/api/auth/${path}`, { ...init, signal: AbortSignal.timeout(25000) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || '로그인 서버에 연결하지 못했어요.');
  return body;
}

function post(body: unknown): RequestInit {
  return { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

async function acceptSession(session: Session): Promise<void> {
  if (!session.user?.id || !session.token || !Number.isFinite(session.expiresAt)) throw new Error('로그인 응답을 확인하지 못했어요.');
  await write(sessionKey, JSON.stringify(session));
  setSession(session);
}

export async function restoreSession(): Promise<void> {
  const saved = await read(sessionKey);
  if (!saved) return;
  let session: Session;
  try { session = JSON.parse(saved); } catch { await write(sessionKey, null); return; }
  if (!session.token || !session.user?.id || session.expiresAt <= Date.now()) {
    await write(sessionKey, null);
    return;
  }
  // 확인한 탈퇴 요청은 재실행할 수 있다. 서버는 이미 끝난 삭제도 같은 세션으로 확인한다.
  if (session.user.deleting) {
    setSession(session);
    return;
  }
  const response = await fetch('/api/auth/session', {
    headers: { Authorization: `Bearer ${session.token}` }, signal: AbortSignal.timeout(15000),
  });
  if (response.status === 401) { await write(sessionKey, null); setSession(null); return; }
  if (!response.ok) throw new Error('로그인 상태를 확인하지 못했어요. 연결을 확인하고 다시 시도해 주세요.');
  const { user } = await response.json();
  await acceptSession({ ...session, user });
}

export async function finishBrowserLogin(url: string): Promise<void> {
  const saved = await read(pendingKey);
  if (!saved) throw new Error('로그인을 다시 시작해 주세요.');
  const pending = JSON.parse(saved);
  const result = new URL(url);
  const ticket = result.searchParams.get('ticket');
  if (!ticket) { await write(pendingKey, null); return; }
  const session = await authRequest('complete', post({ ticket, verifier: pending.verifier }));
  await acceptSession(session);
  await write(pendingKey, null);
}

export async function signIn(provider: LoginProvider): Promise<void> {
  if (provider === 'kakao' && Platform.OS === 'web') {
    throw new Error('카카오톡 로그인은 말똑무 iPhone·Android 앱에서 이용해 주세요.');
  }
  if (provider === 'kakao' && !process.env.EXPO_PUBLIC_KAKAO_NATIVE_APP_KEY) {
    throw new Error('카카오 로그인을 준비하고 있어요. 개발자 앱 등록 후 이용할 수 있어요.');
  }
  const verifier = Array.from(Crypto.getRandomBytes(32), byte => byte.toString(16).padStart(2, '0')).join('');
  const challenge = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier);
  const start = await authRequest('start', post({ provider, platform: Platform.OS, challenge }));
  try {
    if (provider === 'kakao') {
      const Kakao = await import('@react-native-seoul/kakao-login');
      const token = await Kakao.login();
      await acceptSession(await authRequest('complete', post({ state: start.state, verifier, accessToken: token.accessToken })));
    } else if (Platform.OS === 'ios') {
      if (!await AppleAuthentication.isAvailableAsync()) throw new Error('이 기기에서는 Apple 로그인을 사용할 수 없어요. 카카오 로그인을 이용해 주세요.');
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME], nonce: start.nonce, state: start.state,
      });
      if (credential.state !== start.state || !credential.authorizationCode) throw new Error('Apple 로그인 요청을 확인하지 못했어요.');
      const name = credential.fullName ? AppleAuthentication.formatFullName(credential.fullName) : '';
      await acceptSession(await authRequest('complete', post({ state: start.state, verifier, code: credential.authorizationCode, name })));
    } else {
      await write(pendingKey, JSON.stringify({ verifier }));
      if (Platform.OS === 'web') { window.location.assign(start.url); return; }
      const result = await WebBrowser.openAuthSessionAsync(start.url, returnUrl);
      if (result.type === 'success') await finishBrowserLogin(result.url);
      else await write(pendingKey, null);
    }
  } catch (error) {
    const code = (error as { code?: string }).code ?? '';
    if (['ERR_REQUEST_CANCELED', 'E_CANCELLED_OPERATION', 'E_CANCELED_OPERATION', 'E_CANCELLED'].includes(code)) return;
    throw error;
  }
}

export async function signOut(): Promise<void> {
  await authRequest('session', { method: 'POST', headers: sessionHeaders() });
  await write(sessionKey, null);
  setSession(null);
}

export async function closeAccount(): Promise<void> {
  const session = getSession();
  if (!session) throw new Error('먼저 로그인해 주세요.');
  const deleting = { ...session, user: { ...session.user, deleting: true } };
  await write(sessionKey, JSON.stringify(deleting));
  await authRequest('session', { method: 'DELETE', headers: sessionHeaders() });
  // 업로드가 끝나기 전에 저장소를 지우면 늦은 응답이 기록을 다시 남길 수 있다.
  await clearHistory(session.user.id);
  await clearConversation(session.user.id);
  await write(sessionKey, null);
  setSession(null);
}
