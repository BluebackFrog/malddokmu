import { browserCookieName, clearBrowserCookie, deleteMember, requireMember, restoreBrowserSession, sessionHash } from '../../../server/auth';
import { isNativeGuest, prepareGuestIdentity } from '../../../server/guest';
import { discardPreparation } from '../../../server/preparedTurn';
import { apiError, sheets } from '../../../server/sheets';

export async function GET(request: Request): Promise<Response> {
  try {
    const headers = new Headers({ 'Cache-Control': 'no-store' });
    if (request.headers.get('X-Malddokmu-Browser') === '1' && !request.headers.has('Authorization')) {
      const hasBrowserSession = request.headers.get('cookie')?.split(';').some(part => part.trim().startsWith(browserCookieName + '='));
      const guest = hasBrowserSession ? await prepareGuestIdentity(request) : undefined;
      const session = await restoreBrowserSession(request, guest?.guestHash);
      if (!session) return new Response(null, { status: 204, headers });
      if (guest?.setCookie) headers.set('Set-Cookie', guest.setCookie);
      return Response.json(session, { headers });
    }
    const guest = isNativeGuest(request) ? await prepareGuestIdentity(request) : undefined;
    const user = await requireMember(request, guest?.guestHash);
    return Response.json({ user, guestToken: guest?.nativeToken }, { headers });
  }
  catch (error) { return apiError(error); }
}

function signedOut(request: Request) {
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  if (request.headers.get('authorization')?.startsWith('Bearer web-')) headers.set('Set-Cookie', clearBrowserCookie);
  return Response.json({ ok: true }, { headers });
}

export async function POST(request: Request): Promise<Response> {
  try {
    const owner = { sessionHash: await sessionHash(request) };
    await discardPreparation(owner, true);
    await sheets('auth.logout', owner);
    return signedOut(request);
  } catch (error) { return apiError(error); }
}

export async function DELETE(request: Request): Promise<Response> {
  try { await deleteMember(request); return signedOut(request); }
  catch (error) { return apiError(error); }
}
