import { apiError } from '../../../server/sheets';
import { prepareConversation } from '../../../server/trial';

export async function POST(request: Request) {
  try {
    await prepareConversation(request);
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return apiError(error); }
}
