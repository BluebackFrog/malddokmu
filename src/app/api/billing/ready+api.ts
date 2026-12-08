import { readyPayment } from '../../../server/kakaoPay';
import { apiError } from '../../../server/sheets';

export async function POST(request: Request): Promise<Response> {
  try {
    return Response.json(await readyPayment(request), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return apiError(error); }
}
