import { clearBrowserCookie, deleteMember, requireMember, restoreBrowserSession, sessionHash } from '../../../server/auth';
import { apiError, sheets } from '../../../server/sheets';

export async function GET(request: Request): Promise<Response> {
  try {
    const headers = { 'Cache-Control': 'no-store' };
    if (request.headers.get('X-Malddokmu-Browser') === '1' && !request.headers.has('Authorization')) {
      const session = await restoreBrowserSession(request);
      return session ? Response.json(session, { headers }) : new Response(null, { status: 204, headers });
    }
    return Response.json({ user: await requireMember(request) }, { headers });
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
    await sheets('auth.logout', { sessionHash: await sessionHash(request) });
    return signedOut(request);
  } catch (error) { return apiError(error); }
}

export async function DELETE(request: Request): Promise<Response> {
  try { await deleteMember(request); return signedOut(request); }
  catch (error) { return apiError(error); }
}
