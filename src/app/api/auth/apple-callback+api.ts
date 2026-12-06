import { appleCallback } from '../../../server/auth';
import { ApiError } from '../../../server/sheets';

export async function POST(request: Request): Promise<Response> {
  try {
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded') throw new Error();
    const body = await request.text();
    if (body.length > 24000) throw new Error();
    const destination = await appleCallback(new URLSearchParams(body));
    return new Response(null, { status: 303, headers: { Location: destination, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
  } catch (error) {
    if (error instanceof ApiError && error.status === 503) {
      return new Response(error.message, { status: 503, headers: {
        'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
      } });
    }
    return new Response('<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>말똑무 로그인</title><body><h1>로그인을 완료하지 못했어요.</h1><p>이 창을 닫고 말똑무에서 다시 시도해 주세요.</p></body></html>', {
      status: 400, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
    });
  }
}
