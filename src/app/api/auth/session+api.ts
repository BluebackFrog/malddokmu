import { deleteMember, requireMember, sessionHash } from '../../../server/auth';
import { apiError, sheets } from '../../../server/sheets';

export async function GET(request: Request): Promise<Response> {
  try { return Response.json({ user: await requireMember(request) }, { headers: { 'Cache-Control': 'no-store' } }); }
  catch (error) { return apiError(error); }
}

export async function POST(request: Request): Promise<Response> {
  try {
    await sheets('auth.logout', { sessionHash: await sessionHash(request) });
    return Response.json({ ok: true });
  } catch (error) { return apiError(error); }
}

export async function DELETE(request: Request): Promise<Response> {
  try { await deleteMember(request); return Response.json({ ok: true }); }
  catch (error) { return apiError(error); }
}
