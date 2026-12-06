import { startGuest } from '../../../server/guest';
import { apiError } from '../../../server/sheets';

export async function POST(request: Request) {
  try { return await startGuest(request); }
  catch (error) { return apiError(error); }
}
