import { googleCallback } from '../../../server/auth';

export async function GET(request: Request): Promise<Response> {
  let destination: string;
  try {
    destination = await googleCallback(new URL(request.url).searchParams);
  } catch {
    destination = '/auth?failed=1';
  }
  return new Response(null, { status: 303, headers: {
    Location: destination, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
  } });
}
