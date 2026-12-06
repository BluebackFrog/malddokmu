import { assertBrowserOrigin, browserLoginResponse, completeLogin } from '../../../server/auth';
import { apiError, readJson } from '../../../server/sheets';

export async function POST(request: Request): Promise<Response> {
  try {
    const browser = request.headers.get('X-Malddokmu-Browser') === '1';
    if (browser) assertBrowserOrigin(request);
    const session = await completeLogin(await readJson(request));
    return browser ? await browserLoginResponse(session) : Response.json(session, { headers: { 'Cache-Control': 'no-store' } });
  }
  catch (error) { return apiError(error); }
}
