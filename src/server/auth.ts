import { isFreeBeta } from '../serviceMode';
import { createRemoteJWKSet, EncryptJWT, importPKCS8, jwtDecrypt, jwtVerify, SignJWT } from 'jose';
import type { LoginProvider, Member, Session } from '../auth/types';
import { appleLoginPendingLabel, isAppleLoginEnabled } from '../auth/availability';
import { ApiError, field, sheets } from './sheets';
import { seniorEligibility, type KakaoAccount } from './kakaoAge';
import { closePreparedAccount, discardPreparation } from './preparedTurn';
import { removeMemberState } from './turnStore';

type LoginState = { provider: LoginProvider; platform: string; challenge: string; jti: string; consentMemberId?: string };
type Identity = { provider: LoginProvider; subject: string; name: string; credential: string; seniorEligibility?: string };
const issuer = 'malddokmu';
const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const appleKeys = createRemoteJWKSet(new URL('https://appleid.apple.com/auth/keys'));

function setting(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new ApiError(503, '로그인 연결을 준비하고 있어요. 잠시 후 다시 시도해 주세요.');
  return value;
}

async function secret(): Promise<Uint8Array> {
  const value = setting('AUTH_SECRET');
  if (value.length < 32) throw new ApiError(503, '로그인 서버 설정을 확인해야 해요.');
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
}

export async function hash(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function randomToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function seal(data: Record<string, unknown>, audience: string, expiry?: string): Promise<string> {
  let token = new EncryptJWT(data).setProtectedHeader({ alg: 'dir', enc: 'A256GCM' }).setIssuer(issuer).setAudience(audience).setIssuedAt();
  if (expiry) token = token.setExpirationTime(expiry);
  return token.encrypt(await secret());
}

export async function unseal(token: string, audience: string): Promise<Record<string, unknown>> {
  try { return (await jwtDecrypt(token, await secret(), { issuer, audience })).payload; }
  catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(401, '로그인 요청이 만료됐어요. 다시 시작해 주세요.');
  }
}

export function publicOrigin(): string {
  const url = new URL(setting('AUTH_PUBLIC_URL'));
  if (url.protocol !== 'https:') throw new ApiError(503, '로그인 서버의 HTTPS 주소가 필요해요.');
  return url.origin;
}

function callbackUrl(provider: LoginProvider): string { return `${publicOrigin()}/api/auth/${provider}-callback`; }

function requireLoginAvailable(provider: unknown) {
  if (provider === 'apple' && !isAppleLoginEnabled()) {
    throw new ApiError(503, appleLoginPendingLabel + '이에요. 카카오톡으로 로그인해 주세요.');
  }
}

export async function startLogin(body: Record<string, unknown>, request?: Request) {
  const provider = body.provider;
  const platform = body.platform;
  if (!['kakao', 'apple', 'google'].includes(String(provider)) || !['ios', 'android', 'web'].includes(String(platform))) {
    throw new ApiError(400, '로그인 방법을 확인해 주세요.');
  }
  requireLoginAvailable(provider);
  const challenge = field(body, 'challenge', 64);
  if (!/^[a-f0-9]{64}$/.test(challenge)) throw new ApiError(400, '로그인 요청을 확인해 주세요.');
  if (provider === 'kakao') {
    setting('KAKAO_APP_ID');
    setting('KAKAO_ADMIN_KEY');
  } else if (provider === 'google') {
    setting('GOOGLE_CLIENT_ID');
    setting('GOOGLE_CLIENT_SECRET');
  } else {
    setting('APPLE_TEAM_ID'); setting('APPLE_KEY_ID'); setting('APPLE_PRIVATE_KEY');
    setting(platform === 'ios' ? 'APPLE_BUNDLE_ID' : 'APPLE_SERVICE_ID');
  }
  let consentMemberId: string | undefined;
  if (body.seniorConsent === true) {
    if (isFreeBeta()) throw new ApiError(403, '베타 기간에는 연령을 확인하지 않아요.');
    if (provider !== 'kakao' || !request) throw new ApiError(400, '카카오 계정으로 로그인한 뒤 확인해 주세요.');
    const member = await requireMember(request);
    if (member.provider !== 'kakao' || member.deleting) throw new ApiError(401, '카카오 계정을 다시 확인해 주세요.');
    consentMemberId = member.id;
  }
  const nonce = crypto.randomUUID();
  const state = await new SignJWT({ provider, platform, challenge, consentMemberId }).setProtectedHeader({ alg: 'HS256' })
    .setIssuer(issuer).setAudience('login').setJti(nonce).setIssuedAt().setExpirationTime('10m').sign(await secret());
  let url: string | undefined;
  if (provider === 'kakao' && (platform === 'web' || consentMemberId)) {
    const params = new URLSearchParams({ client_id: setting('KAKAO_REST_API_KEY'), redirect_uri: callbackUrl('kakao'),
      response_type: 'code', state });
    if (consentMemberId) params.set('scope', 'birthyear,birthday');
    url = `https://kauth.kakao.com/oauth/authorize?${params}`;
  } else if (provider === 'google') {
    const params = new URLSearchParams({
      client_id: setting('GOOGLE_CLIENT_ID'), redirect_uri: callbackUrl('google'),
      response_type: 'code', scope: 'openid profile', state, nonce,
      // 탈퇴 시 Google 연결도 해제할 수 있도록 철회용 토큰을 함께 받는다.
      access_type: 'offline', prompt: 'consent',
    });
    url = `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
  } else if (provider === 'apple' && platform !== 'ios') {
    const params = new URLSearchParams({ client_id: setting('APPLE_SERVICE_ID'), redirect_uri: callbackUrl('apple'),
      response_type: 'code', response_mode: 'form_post', scope: 'name', state, nonce });
    url = `https://appleid.apple.com/auth/authorize?${params}`;
  }
  return { state, nonce, url };
}

async function verifyState(token: string): Promise<LoginState> {
  try {
    const { payload } = await jwtVerify(token, await secret(), { algorithms: ['HS256'], issuer, audience: 'login' });
    if (!payload.jti || !['apple', 'kakao', 'google'].includes(String(payload.provider)) || typeof payload.challenge !== 'string') throw new Error();
    requireLoginAvailable(payload.provider);
    if (isFreeBeta() && payload.consentMemberId) throw new ApiError(403, '베타 기간에는 연령을 확인하지 않아요.');
    return payload as unknown as LoginState;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(401, '로그인 요청이 만료됐어요. 다시 시작해 주세요.');
  }
}

async function providerJson(url: string, options: RequestInit): Promise<Record<string, unknown>> {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new ApiError(response.status >= 500 ? 502 : 401, '로그인을 확인하지 못했어요. 다시 시작해 주세요.');
  return response.json();
}

async function kakaoIdentity(accessToken: string): Promise<Identity> {
  const headers = { Authorization: `Bearer ${accessToken}` };
  const info = await providerJson('https://kapi.kakao.com/v1/user/access_token_info', { headers });
  if (String(info.app_id) !== setting('KAKAO_APP_ID') || !Number.isSafeInteger(info.id) || typeof info.expires_in !== 'number' || info.expires_in <= 0) {
    throw new ApiError(401, '말똑무의 카카오 로그인인지 확인하지 못했어요.');
  }
  const propertyKeys = ['kakao_account.profile'];
  if (!isFreeBeta()) propertyKeys.push('kakao_account.birthyear', 'kakao_account.birthday');
  const profile = await providerJson('https://kapi.kakao.com/v2/user/me', {
    method: 'POST', headers, body: new URLSearchParams({ property_keys: JSON.stringify(propertyKeys) }),
  });
  if (profile.id !== info.id) throw new ApiError(401, '카카오 회원 정보가 일치하지 않아요.');
  const account = profile.kakao_account as KakaoAccount | undefined;
  const nickname = account?.profile?.nickname;
  const name = typeof nickname === 'string' ? nickname.slice(0, 80) : '';
  const identity: Identity = { provider: 'kakao', subject: String(info.id), name, credential: '' };
  if (!isFreeBeta()) identity.seniorEligibility = seniorEligibility(account);
  return identity;
}

async function appleSecret(clientId: string): Promise<string> {
  const key = await importPKCS8(setting('APPLE_PRIVATE_KEY').replace(/\\n/g, '\n'), 'ES256');
  return new SignJWT({}).setProtectedHeader({ alg: 'ES256', kid: setting('APPLE_KEY_ID') })
    .setIssuer(setting('APPLE_TEAM_ID')).setSubject(clientId).setAudience('https://appleid.apple.com')
    .setIssuedAt().setExpirationTime('5m').sign(key);
}

export async function appleIdentity(code: string, state: LoginState, name: string): Promise<Identity> {
  const clientId = setting(state.platform === 'ios' ? 'APPLE_BUNDLE_ID' : 'APPLE_SERVICE_ID');
  const body = new URLSearchParams({ client_id: clientId, client_secret: await appleSecret(clientId), code, grant_type: 'authorization_code' });
  if (state.platform !== 'ios') body.set('redirect_uri', callbackUrl('apple'));
  const tokens = await providerJson('https://appleid.apple.com/auth/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body,
  });
  let subject: string;
  try {
    if (typeof tokens.id_token !== 'string') throw new Error();
    const { payload } = await jwtVerify(tokens.id_token, appleKeys, {
      algorithms: ['RS256'], issuer: 'https://appleid.apple.com', audience: clientId,
    });
    if (!payload.sub || payload.nonce !== state.jti || typeof tokens.refresh_token !== 'string') throw new Error();
    subject = payload.sub;
  } catch { throw new ApiError(401, 'Apple 인증 정보를 확인하지 못했어요.'); }
  return { provider: 'apple', subject, name: name.slice(0, 80),
    credential: await seal({ token: tokens.refresh_token, clientId }, 'provider-credential') };
}

async function browserTicket(identity: Identity, state: LoginState, destination: string) {
  const ticket = await seal({ identity, state }, 'login-ticket', '2m');
  return `${destination}?ticket=${encodeURIComponent(ticket)}`;
}

export async function kakaoCallback(params: URLSearchParams): Promise<string> {
  const state = await verifyState(field({ state: params.get('state') }, 'state'));
  if (state.provider !== 'kakao' || (state.platform !== 'web' && !state.consentMemberId)) throw new ApiError(400, '카카오 웹 로그인을 다시 시작해 주세요.');
  const destination = state.platform === 'web' ? `${publicOrigin()}/auth` : 'malddokmu://auth';
  if (params.get('error') === 'access_denied') return `${destination}?cancelled=1`;
  if (params.has('error')) return `${destination}?failed=1`;
  const code = field({ code: params.get('code') }, 'code');
  const body = new URLSearchParams({ grant_type: 'authorization_code', client_id: setting('KAKAO_REST_API_KEY'),
    redirect_uri: callbackUrl('kakao'), code });
  const clientSecret = process.env.KAKAO_CLIENT_SECRET?.trim();
  if (clientSecret) body.set('client_secret', clientSecret);
  const tokens = await providerJson('https://kauth.kakao.com/oauth/token', { method: 'POST', body });
  const identity = await kakaoIdentity(field(tokens, 'access_token'));
  return browserTicket(identity, state, destination);
}

async function googleIdentity(code: string, nonce: string): Promise<Identity> {
  const clientId = setting('GOOGLE_CLIENT_ID');
  const body = new URLSearchParams({
    grant_type: 'authorization_code', client_id: clientId, client_secret: setting('GOOGLE_CLIENT_SECRET'),
    redirect_uri: callbackUrl('google'), code,
  });
  const tokens = await providerJson('https://oauth2.googleapis.com/token', { method: 'POST', body });
  const { payload } = await jwtVerify(field(tokens, 'id_token'), googleKeys, {
    algorithms: ['RS256'], issuer: ['https://accounts.google.com', 'accounts.google.com'], audience: clientId,
    requiredClaims: ['sub', 'iat', 'exp', 'nonce'],
  });
  if (payload.nonce !== nonce || typeof payload.sub !== 'string' || !payload.sub ||
      (payload.azp !== undefined && payload.azp !== clientId)) {
    throw new ApiError(401, 'Google 로그인 정보를 확인하지 못했어요.');
  }
  const credential = await seal({ token: field(tokens, 'refresh_token') }, 'provider-credential');
  return { provider: 'google', subject: payload.sub, name: typeof payload.name === 'string' ? payload.name.slice(0, 80) : '', credential };
}

export async function googleCallback(params: URLSearchParams): Promise<string> {
  const state = await verifyState(field({ state: params.get('state') }, 'state'));
  if (state.provider !== 'google') throw new ApiError(400, 'Google 로그인을 다시 시작해 주세요.');
  const destination = state.platform === 'web' ? `${publicOrigin()}/auth` : 'malddokmu://auth';
  if (params.get('error') === 'access_denied') return `${destination}?cancelled=1`;
  if (params.has('error')) return `${destination}?failed=1`;
  try {
    const identity = await googleIdentity(field({ code: params.get('code') }, 'code'), state.jti);
    return await browserTicket(identity, state, destination);
  } catch {
    // 인증을 시작한 기기로 돌아간다. 제공자 오류나 토큰은 주소에 넣지 않는다.
    return `${destination}?failed=1`;
  }
}

export async function appleCallback(form: URLSearchParams): Promise<string> {
  const state = await verifyState(String(form.get('state') ?? ''));
  if (state.provider !== 'apple' || state.platform === 'ios') throw new ApiError(400, '로그인 요청을 확인해 주세요.');
  const destination = state.platform === 'web' ? `${publicOrigin()}/auth` : 'malddokmu://auth';
  if (form.has('error')) return `${destination}?cancelled=1`;
  let name = '';
  const raw = form.get('user');
  if (typeof raw === 'string' && raw.length < 2000) {
    try {
      const user = JSON.parse(raw);
      name = [user.name?.lastName, user.name?.firstName].filter(part => typeof part === 'string').join(' ');
    } catch { throw new ApiError(400, 'Apple 회원 정보를 읽지 못했어요.'); }
  }
  const code = String(form.get('code') ?? '');
  if (!code || code.length > 8000) throw new ApiError(400, 'Apple 인증 코드가 필요해요.');
  const identity = await appleIdentity(code, state, name);
  // 앱 링크에는 1회용 암호화 티켓만 전달한다. 로그인한 기기의 검증값이 있어야 교환할 수 있다.
  return browserTicket(identity, state, destination);
}

export async function completeLogin(body: Record<string, unknown>, guestHash?: string): Promise<Session> {
  let state: LoginState;
  let identity: Identity;
  const verifier = field(body, 'verifier', 128);
  if (typeof body.ticket === 'string') {
    const ticket = await unseal(field(body, 'ticket'), 'login-ticket');
    state = ticket.state as LoginState;
    requireLoginAvailable(state.provider);
    identity = ticket.identity as Identity;
  } else {
    state = await verifyState(field(body, 'state'));
    if (state.platform === 'web' || state.provider === 'google' || state.consentMemberId) throw new ApiError(400, '브라우저에서 로그인을 마친 뒤 다시 시도해 주세요.');
    if (await hash(verifier) !== state.challenge) throw new ApiError(401, '로그인을 시작한 기기에서 다시 시도해 주세요.');
    identity = state.provider === 'kakao' ? await kakaoIdentity(field(body, 'accessToken'))
      : await appleIdentity(field(body, 'code'), state, typeof body.name === 'string' ? body.name : '');
  }
  if (await hash(verifier) !== state.challenge) throw new ApiError(401, '로그인을 시작한 기기에서 다시 시도해 주세요.');
  const token = randomToken();
  const expiresAt = Date.now() + 30 * 24 * 60 * 60 * 1000;
  const { user } = await sheets<{ user: Member }>('auth.login', {
    identity, consentMemberId: state.consentMemberId, nonce: state.jti, sessionHash: await hash(token), expiresAt, guestHash,
  });
  if (guestHash) await discardPreparation({ guestHash }, false);
  return { token, expiresAt, user };
}

export async function sessionHash(request: Request): Promise<string> {
  const authorization = request.headers.get('authorization');
  if (authorization?.startsWith('Bearer web-')) {
    const browser = await browserCredential(request);
    if (browser && authorization === `Bearer ${await browserHandle(browser.token)}`) return hash(browser.token);
    throw new ApiError(401, '로그인이 만료됐어요. 다시 로그인해 주세요.');
  }
  const token = authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if (!token) throw new ApiError(401, '로그인한 뒤 이용해 주세요.');
  return hash(token);
}

export const browserCookieName = '__Secure-malddokmu_session';
const cookieAttributes = 'Path=/api/; HttpOnly; Secure; SameSite=Strict';

function browserHandle(token: string) {
  return hash('browser-session:' + token).then(digest => 'web-' + digest);
}

export function assertBrowserOrigin(request: Request) {
  const origin = request.headers.get('origin');
  const site = request.headers.get('sec-fetch-site');
  if ((origin && origin !== publicOrigin()) || (site && site !== 'same-origin')) {
    throw new ApiError(403, '말똑무에서 다시 로그인해 주세요.');
  }
}

export const clearBrowserCookie = `${browserCookieName}=; ${cookieAttributes}; Max-Age=0`;

export async function browserLoginResponse(session: Session, newGuestCookie?: string) {
  const cookie = await seal({ token: session.token, expiresAt: session.expiresAt }, 'browser-session', '30d');
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  headers.append('Set-Cookie', `${browserCookieName}=${cookie}; ${cookieAttributes}; Expires=${new Date(session.expiresAt).toUTCString()}`);
  if (newGuestCookie) headers.append('Set-Cookie', newGuestCookie);
  return Response.json({ ...session, token: await browserHandle(session.token) }, { headers });
}

async function browserCredential(request: Request) {
  assertBrowserOrigin(request);
  const cookie = request.headers.get('cookie')?.split(';').map(part => part.trim()).find(part => part.startsWith(browserCookieName + '='));
  if (!cookie) return null;
  const { token, expiresAt } = await unseal(cookie.slice(browserCookieName.length + 1), 'browser-session');
  if (typeof token !== 'string' || typeof expiresAt !== 'number' || expiresAt <= Date.now()) {
    throw new ApiError(401, '로그인이 만료됐어요. 다시 로그인해 주세요.');
  }
  return { token, expiresAt };
}

export async function restoreBrowserSession(request: Request, guestHash?: string): Promise<Session | null> {
  const saved = await browserCredential(request);
  if (!saved) return null;
  const { user } = await sheets<{ user: Member }>('auth.session', { sessionHash: await hash(saved.token), guestHash });
  if (guestHash) await discardPreparation({ guestHash }, false);
  return { user, expiresAt: saved.expiresAt, token: await browserHandle(saved.token) };
}

export async function requireMember(request: Request, guestHash?: string): Promise<Member> {
  const result = await sheets<{ user: Member }>('auth.session', { sessionHash: await sessionHash(request), guestHash });
  if (guestHash) await discardPreparation({ guestHash }, false);
  return result.user;
}

export async function deleteMember(request: Request): Promise<void> {
  const digest = await sessionHash(request);
  // 삭제 중 표시를 먼저 기록해 동시 로그인이나 대화 저장으로 데이터가 다시 생기지 않도록 한다.
  const result = await sheets<{ identity?: Identity; memberId?: string; deleted?: boolean }>('auth.delete.prepare', { sessionHash: digest });
  if (result.deleted) return;
  if (result.memberId) await closePreparedAccount(result.memberId);
  const identity = result.identity;
  if (!identity) throw new ApiError(502, '탈퇴할 계정을 확인하지 못했어요.');
  if (identity.provider === 'kakao') {
    const response = await fetch('https://kapi.kakao.com/v1/user/unlink', {
      method: 'POST', headers: { Authorization: `KakaoAK ${setting('KAKAO_ADMIN_KEY')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ target_id_type: 'user_id', target_id: identity.subject }), signal: AbortSignal.timeout(12000),
    });
    const body = await response.json();
    if (!response.ok && body.code !== -101) throw new ApiError(502, '카카오 연결 해제를 완료하지 못했어요. 탈퇴를 다시 눌러 주세요.');
  } else if (identity.provider === 'google') {
    const credential = await unseal(identity.credential, 'provider-credential');
    const response = await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST', body: new URLSearchParams({ token: field(credential, 'token') }), signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      // 사용자가 Google에서 먼저 철회했거나 삭제를 재시도해도 회원 삭제를 마친다.
      if (response.status !== 400 || error.error !== 'invalid_token') {
        throw new ApiError(502, 'Google 연결 해제를 완료하지 못했어요. 탈퇴를 다시 눌러 주세요.');
      }
    }
  } else {
    const credential = await unseal(identity.credential, 'provider-credential');
    const clientId = String(credential.clientId);
    const response = await fetch('https://appleid.apple.com/auth/revoke', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, client_secret: await appleSecret(clientId), token: String(credential.token), token_type_hint: 'refresh_token' }),
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw new ApiError(502, 'Apple 연결 해제를 완료하지 못했어요. 탈퇴를 다시 눌러 주세요.');
  }
  // 삭제 중인 회원의 마지막 이용 확인 정보도 함께 정리한다.
  const { user } = await sheets<{ user: Member }>('auth.session', { sessionHash: digest });
  await removeMemberState('member-' + await hash(user.id));
  await sheets('auth.delete.finish', { sessionHash: digest });
}
