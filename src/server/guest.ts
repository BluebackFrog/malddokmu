import { assertBrowserOrigin, browserCookieName, hash, randomToken, restoreBrowserSession, seal, unseal } from './auth';
import { ApiError } from './sheets';
import { prepareGuestQuota } from './afterTurn';

const guestCookie = 'malddokmu_guest';

function cookieValue(request: Request, name: string) {
  return request.headers.get('cookie')?.split(';').map(part => part.trim())
    .find(part => part.startsWith(name + '='))?.slice(name.length + 1);
}

export function isNativeGuest(request: Request) {
  if (request.headers.get('X-Malddokmu-Guest') !== 'native') return false;
  // 브라우저는 HttpOnly 쿠키만 사용한다. 앱에만 보안 저장소용 자격 정보를 응답한다.
  if (request.headers.has('origin') || request.headers.has('sec-fetch-site') || request.headers.has('X-Malddokmu-Browser')) {
    throw new ApiError(403, '말똑무에서 다시 시도해 주세요.');
  }
  return true;
}

export async function requireGuestRequest(request: Request) {
  if (isNativeGuest(request)) return;
  if (request.headers.get('X-Malddokmu-Guest') !== '1') throw new ApiError(401, '손님 대화방에서 다시 시작해 주세요.');
  const url = new URL(request.url);
  const local = process.env.NODE_ENV !== 'production' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  const origin = request.headers.get('origin');
  const site = request.headers.get('sec-fetch-site');
  if (!(local && (!origin || origin === url.origin) && (!site || site === 'same-origin'))) assertBrowserOrigin(request);

  if (!cookieValue(request, browserCookieName)) return;
  try {
    if (await restoreBrowserSession(request)) throw new ApiError(409, '로그인한 대화방에서 이어가세요.', 'member_session');
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error;
  }
}

export async function guestIdentity(request: Request): Promise<string | undefined> {
  const native = isNativeGuest(request);
  const token = native ? request.headers.get('X-Malddokmu-Guest-Token') : cookieValue(request, guestCookie);
  if (!token) return;
  if (token.length > 2048) throw new ApiError(401, '손님 대화방을 다시 열어 주세요.');
  const { id } = await unseal(token, native ? 'native-guest-trial' : 'guest-trial');
  if (typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) throw new ApiError(401, '손님 대화방을 다시 열어 주세요.');
  return hash('guest:' + id);
}

type GuestIdentity = { guestHash: string; newlyIssued?: true; setCookie?: string; nativeToken?: string };

export async function prepareGuestIdentity(request: Request): Promise<GuestIdentity> {
  const native = isNativeGuest(request);
  try {
    const guestHash = await guestIdentity(request);
    if (guestHash) return { guestHash, nativeToken: native ? request.headers.get('X-Malddokmu-Guest-Token')! : undefined };
  } catch (error) {
    // 키 교체로 예전 자격 정보를 읽지 못해도 손님 입장과 정상 로그인을 다시 시작할 수 있다.
    if (!(error instanceof ApiError) || error.status !== 401) throw error;
  }
  const id = randomToken();
  const guestHash = await hash('guest:' + id);
  if (native) return { guestHash, newlyIssued: true, nativeToken: await seal({ id }, 'native-guest-trial') };
  const token = await seal({ id }, 'guest-trial');
  const secure = new URL(request.url).protocol === 'https:' || process.env.NODE_ENV === 'production';
  const setCookie = guestCookie + '=' + token + '; Path=/api/; HttpOnly; SameSite=Strict; Max-Age=34560000' + (secure ? '; Secure' : '');
  return { guestHash, newlyIssued: true, setCookie };
}

export async function startGuest(request: Request) {
  await requireGuestRequest(request);
  const guest = await prepareGuestIdentity(request);
  if (request.headers.get('X-Malddokmu-Quota') === 'after-turn' && request.headers.get('X-Malddokmu-Sync') !== 'prepared') {
    try {
      await prepareGuestQuota(guest.guestHash, guest.newlyIssued === true);
    } catch {
      // 입장 중 확인에 실패해도 첫 대화에서 원래의 시트 검사를 다시 수행한다.
      console.warn('손님 이용 상태를 첫 전송에서 다시 확인합니다.');
    }
  }
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  if (guest.nativeToken) return Response.json({ guestToken: guest.nativeToken }, { headers });
  if (guest.setCookie) headers.set('Set-Cookie', guest.setCookie);
  return new Response(null, { status: 204, headers });
}
