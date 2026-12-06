import { assertBrowserOrigin, browserLoginResponse, completeLogin } from '../../../server/auth';
import { isNativeGuest, prepareGuestIdentity } from '../../../server/guest';
import { apiError, readJson } from '../../../server/sheets';

export async function POST(request: Request): Promise<Response> {
  try {
    const browser = request.headers.get('X-Malddokmu-Browser') === '1';
    if (browser) assertBrowserOrigin(request);
    const native = isNativeGuest(request);
    const guest = browser || native ? await prepareGuestIdentity(request) : undefined;
    const session = await completeLogin(await readJson(request), guest?.guestHash);
    if (browser) return await browserLoginResponse(session, guest?.setCookie);
    return Response.json({ ...session, guestToken: guest?.nativeToken }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return apiError(error); }
}
