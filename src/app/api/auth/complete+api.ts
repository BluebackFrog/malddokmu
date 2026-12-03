import { completeLogin } from '../../../server/auth';
import { apiError, readJson } from '../../../server/sheets';

export async function POST(request: Request): Promise<Response> {
  try { return Response.json(await completeLogin(await readJson(request)), { headers: { 'Cache-Control': 'no-store' } }); }
  catch (error) { return apiError(error); }
}
