export class ApiError extends Error {
  constructor(public status: number, message: string, public readonly code?: 'daily_limit') { super(message); }
}

export function apiError(error: unknown): Response {
  const known = error instanceof ApiError;
  const body = known ? { error: error.message, code: error.code } : { error: '서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.' };
  return Response.json(body, {
    status: known ? error.status : 502,
    headers: { 'Cache-Control': 'no-store' },
  });
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
    throw new ApiError(415, 'JSON 형식의 요청이 필요해요.');
  }
  const text = await request.text();
  if (text.length > 24000) throw new ApiError(413, '요청이 너무 길어요.');
  let body;
  try { body = JSON.parse(text); } catch { throw new ApiError(400, '요청을 읽을 수 없어요.'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ApiError(400, '요청 형식을 확인해 주세요.');
  return body;
}

export function field(body: Record<string, unknown>, key: string, max = 8000): string {
  const value = body[key];
  if (typeof value !== 'string' || !value || value.length > max) throw new ApiError(400, '로그인 정보를 확인해 주세요.');
  return value;
}

export async function sheets<T>(action: string, data: Record<string, unknown> = {}): Promise<T> {
  const url = process.env.CHAT_SHEETS_URL;
  const writer = process.env.CHAT_SHEETS_KEY;
  if (!url || !writer) throw new ApiError(503, '회원 서버 연결을 준비하고 있어요.');
  const response = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...data, action, writer }), signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new ApiError(502, '회원 서버에 연결하지 못했어요.');
  const result = await response.json();
  if (result.ok !== true) {
    const status = [401, 409, 429].includes(result.status) ? result.status : 502;
    if (status === 429 && action === 'usage.reserve') {
      const message = data.service === 'chat'
        ? '오늘의 AI 대화 횟수를 모두 사용했어요. 기기 답변은 계속 이용할 수 있어요.'
        : '오늘의 캐릭터 음성 횟수를 모두 사용했어요. 답변은 글로 확인해 주세요.';
      throw new ApiError(429, message, 'daily_limit');
    }
    const message = status === 401 ? '로그인이 만료됐어요. 다시 로그인해 주세요.'
      : status === 409 ? '처리 중인 요청이 있어요. 다시 시도해 주세요.' : '회원 정보를 처리하지 못했어요.';
    throw new ApiError(status, message);
  }
  return result as T;
}
