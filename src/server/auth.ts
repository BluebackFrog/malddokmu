import { createRemoteJWKSet, EncryptJWT, importPKCS8, jwtDecrypt, jwtVerify, SignJWT } from 'jose';
import type { LoginProvider, Member, Session } from '../auth/types';
import { appleLoginPendingLabel, isAppleLoginEnabled } from '../auth/availability';
import { ApiError, field, sheets } from './sheets';

type LoginState = { provider: LoginProvider; platform: string; challenge: string; jti: string };
type Identity = { provider: LoginProvider; subject: string; name: string; credential: string };
const issuer = 'malddokmu';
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

function randomToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function seal(data: Record<string, unknown>, audience: string, expiry?: string): Promise<string> {
  let token = new EncryptJWT(data).setProtectedHeader({ alg: 'dir', enc: 'A256GCM' }).setIssuer(issuer).setAudience(audience).setIssuedAt();
  if (expiry) token = token.setExpirationTime(expiry);
  return token.encrypt(await secret());
}

async function unseal(token: string, audience: string): Promise<Record<string, unknown>> {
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

export async function startLogin(body: Record<string, unknown>) {
  const provider = body.provider;
  const platform = body.platform;
  if (!['kakao', 'apple'].includes(String(provider)) || !['ios', 'android', 'web'].includes(String(platform))) {
    throw new ApiError(400, '로그인 방법을 확인해 주세요.');
  }
  requireLoginAvailable(provider);
  const challenge = field(body, 'challenge', 64);
  if (!/^[a-f0-9]{64}$/.test(challenge)) throw new ApiError(400, '로그인 요청을 확인해 주세요.');
  if (provider === 'kakao') {
    setting('KAKAO_APP_ID');
    setting('KAKAO_ADMIN_KEY');
  } else {
    setting('APPLE_TEAM_ID'); setting('APPLE_KEY_ID'); setting('APPLE_PRIVATE_KEY');
    setting(platform === 'ios' ? 'APPLE_BUNDLE_ID' : 'APPLE_SERVICE_ID');
  }
  const nonce = crypto.randomUUID();
  const state = await new SignJWT({ provider, platform, challenge }).setProtectedHeader({ alg: 'HS256' })
    .setIssuer(issuer).setAudience('login').setJti(nonce).setIssuedAt().setExpirationTime('10m').sign(await secret());
  let url: string | undefined;
  if (provider === 'kakao' && platform === 'web') {
    const params = new URLSearchParams({ client_id: setting('KAKAO_REST_API_KEY'), redirect_uri: callbackUrl('kakao'),
      response_type: 'code', state });
    url = `https://kauth.kakao.com/oauth/authorize?${params}`;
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
    if (!payload.jti || !['apple', 'kakao'].includes(String(payload.provider)) || typeof payload.challenge !== 'string') throw new Error();
    requireLoginAvailable(payload.provider);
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
  const profile = await providerJson('https://kapi.kakao.com/v2/user/me', { headers });
  if (profile.id !== info.id) throw new ApiError(401, '카카오 회원 정보가 일치하지 않아요.');
  const account = profile.kakao_account as { profile?: { nickname?: unknown } } | undefined;
  const nickname = account?.profile?.nickname;
  const name = typeof nickname === 'string' ? nickname.slice(0, 80) : '';
  return { provider: 'kakao', subject: String(info.id), name, credential: '' };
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
  if (state.provider !== 'kakao' || state.platform !== 'web') throw new ApiError(400, '카카오 웹 로그인을 다시 시작해 주세요.');
  const destination = `${publicOrigin()}/auth`;
  if (params.get('error') === 'access_denied') return `${destination}?cancelled=1`;
  const code = field({ code: params.get('code') }, 'code');
  const body = new URLSearchParams({ grant_type: 'authorization_code', client_id: setting('KAKAO_REST_API_KEY'),
    redirect_uri: callbackUrl('kakao'), code });
  const clientSecret = process.env.KAKAO_CLIENT_SECRET?.trim();
  if (clientSecret) body.set('client_secret', clientSecret);
  const tokens = await providerJson('https://kauth.kakao.com/oauth/token', { method: 'POST', body });
  const identity = await kakaoIdentity(field(tokens, 'access_token'));
  return browserTicket(identity, state, destination);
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

export async function completeLogin(body: Record<string, unknown>): Promise<Session> {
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
    if (state.platform === 'web') throw new ApiError(400, '브라우저에서 로그인을 마친 뒤 다시 시도해 주세요.');
    if (await hash(verifier) !== state.challenge) throw new ApiError(401, '로그인을 시작한 기기에서 다시 시도해 주세요.');
    identity = state.provider === 'kakao' ? await kakaoIdentity(field(body, 'accessToken'))
      : await appleIdentity(field(body, 'code'), state, typeof body.name === 'string' ? body.name : '');
  }
  if (await hash(verifier) !== state.challenge) throw new ApiError(401, '로그인을 시작한 기기에서 다시 시도해 주세요.');
  const token = randomToken();
  const expiresAt = Date.now() + 30 * 24 * 60 * 60 * 1000;
  const { user } = await sheets<{ user: Member }>('auth.login', {
    identity, nonce: state.jti, sessionHash: await hash(token), expiresAt,
  });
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

const cookieName = '__Secure-malddokmu_session';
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

export const clearBrowserCookie = `${cookieName}=; ${cookieAttributes}; Max-Age=0`;

export async function browserLoginResponse(session: Session) {
  const cookie = await seal({ token: session.token, expiresAt: session.expiresAt }, 'browser-session', '30d');
  return Response.json({ ...session, token: await browserHandle(session.token) }, { headers: {
    'Cache-Control': 'no-store', 'Set-Cookie': `${cookieName}=${cookie}; ${cookieAttributes}; Expires=${new Date(session.expiresAt).toUTCString()}`,
  } });
}

async function browserCredential(request: Request) {
  assertBrowserOrigin(request);
  const cookie = request.headers.get('cookie')?.split(';').map(part => part.trim()).find(part => part.startsWith(cookieName + '='));
  if (!cookie) return null;
  const { token, expiresAt } = await unseal(cookie.slice(cookieName.length + 1), 'browser-session');
  if (typeof token !== 'string' || typeof expiresAt !== 'number' || expiresAt <= Date.now()) {
    throw new ApiError(401, '로그인이 만료됐어요. 다시 로그인해 주세요.');
  }
  return { token, expiresAt };
}

export async function restoreBrowserSession(request: Request): Promise<Session | null> {
  const saved = await browserCredential(request);
  if (!saved) return null;
  const { user } = await sheets<{ user: Member }>('auth.session', { sessionHash: await hash(saved.token) });
  return { user, expiresAt: saved.expiresAt, token: await browserHandle(saved.token) };
}

export async function requireMember(request: Request): Promise<Member> {
  const result = await sheets<{ user: Member }>('auth.session', { sessionHash: await sessionHash(request) });
  return result.user;
}

type PaidService = 'chat' | 'tts';

export async function authorizeProviderRequest<T>(request: Request, prepare: () => Promise<{ value: T; service?: PaidService }>): Promise<T> {
  const digest = await sessionHash(request);
  request.signal.throwIfAborted();
  let prepared;
  let validationError;
  try { prepared = await prepare(); } catch (error) { validationError = error; }
  request.signal.throwIfAborted();
  const service = prepared?.service;
  const setting = service && (service === 'chat' ? process.env.CHAT_DAILY_LIMIT : process.env.TTS_DAILY_LIMIT)?.trim();
  if (setting && (!/^[1-9]\d*$/.test(setting) || !Number.isSafeInteger(Number(setting)))) {
    throw new ApiError(503, '하루 이용 횟수 설정을 확인하고 있어요. 잠시 후 다시 시도해 주세요.');
  }
  // 잘못된 입력에는 횟수를 쓰지 않는다. 정상 요청은 한 번의 시트 왕복으로 회원과 한도를 함께 확인한다.
  const result = setting
    ? await sheets<{ user: Member }>('usage.reserve', { sessionHash: digest, service, limit: Number(setting) })
    : await sheets<{ user: Member }>('auth.session', { sessionHash: digest });
  if (result.user.deleting) throw new ApiError(401, '회원 탈퇴를 완료해 주세요.');
  if (!prepared) throw validationError;
  request.signal.throwIfAborted();
  return prepared.value;
}

export async function deleteMember(request: Request): Promise<void> {
  const digest = await sessionHash(request);
  // 삭제 중 표시를 먼저 기록해 동시 로그인이나 대화 저장으로 데이터가 다시 생기지 않도록 한다.
  const result = await sheets<{ identity?: Identity; deleted?: boolean }>('auth.delete.prepare', { sessionHash: digest });
  if (result.deleted) return;
  const identity = result.identity;
  if (!identity) throw new ApiError(502, '탈퇴할 계정을 확인하지 못했어요.');
  if (identity.provider === 'kakao') {
    const response = await fetch('https://kapi.kakao.com/v1/user/unlink', {
      method: 'POST', headers: { Authorization: `KakaoAK ${setting('KAKAO_ADMIN_KEY')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ target_id_type: 'user_id', target_id: identity.subject }), signal: AbortSignal.timeout(12000),
    });
    const body = await response.json();
    if (!response.ok && body.code !== -101) throw new ApiError(502, '카카오 연결 해제를 완료하지 못했어요. 탈퇴를 다시 눌러 주세요.');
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
  await sheets('auth.delete.finish', { sessionHash: digest });
}
