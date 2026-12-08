const apk = '/downloads/malddokmu.apk';
const visit = '/measure/final/visit';
const reply = '/measure/final/reply';
const noStore = { 'Cache-Control': 'private, no-store' };

function visitor(request) {
  const cookies = new Map((request.headers.get('cookie') || '').split(/;\s*/).map(item => item.split('=')));
  const id = cookies.get('user') || '';
  const mode = cookies.get('final_app_v1');
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id) || !['live', 'test'].includes(mode)) return null;
  return { id, mode, test: mode === 'test' || new URL(request.url).origin !== 'https://malddokmu.netlify.app' };
}

async function save(data) {
  const endpoint = Netlify.env.get('CHAT_SHEETS_URL');
  const writer = Netlify.env.get('CHAT_SHEETS_KEY');
  if (!endpoint || !writer) throw Error('말똑무 백엔드 연결 설정이 없습니다.');
  const result = await fetch(endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...data, action: 'final.record', writer }), signal: AbortSignal.timeout(15000),
  });
  if (!result.ok || (await result.json()).ok !== true) throw Error('XyZ test 탭 저장을 확인하지 못했습니다.');
}

export default async function finalUsage(request, context) {
  const url = new URL(request.url);
  const person = visitor(request);
  const row = { id: person?.id, test: person?.test, at: new Date().toISOString(), utm: '', device: '' };

  if (url.pathname === apk) {
    const response = await context.next();
    if (person && request.method === 'GET' && [200, 206].includes(response.status) &&
        response.headers.get('content-type')?.includes('application/vnd.android.package-archive')) {
      // APK 응답을 그대로 스트리밍한다. 이어받기와 재요청은 집계 시 같은 ID로 합친다.
      const download = { ...row, kind: 'apk' };
      context.waitUntil(save(download).catch(() => save(download))
        .catch(() => console.error('기말 실험 APK 요청 저장 실패')));
    }
    return response;
  }

  if (request.method !== 'POST') return new Response(null, { status: 405, headers: noStore });
  if (request.headers.get('origin') !== url.origin) return new Response(null, { status: 403, headers: noStore });
  if (!person) return new Response(null, { status: 400, headers: noStore });
  if (url.pathname === visit) {
    row.utm = (url.searchParams.get('utm') || '').trim().slice(0, 160);
    // 스프레드시트에서 수식으로 해석될 수 있는 유입 태그는 제외한다.
    if (/^[=+@'-]/.test(row.utm)) row.utm = '';
    row.kind = 'visit';
    row.device = /Android|iPhone|iPad|iPod|Mobile/i.test(request.headers.get('user-agent') || '') ? 'mobile' : 'desktop';
  } else if (url.pathname === reply) {
    row.kind = 'reply';
    row.firstReply = true;
    const subject = request.headers.get('x-final-visitor');
    const at = request.headers.get('x-final-reply-at');
    if (subject !== null || at !== null) {
      // 대기 중 다른 방문자나 실험 모드로 바뀌면 기존 기록을 새 쿠키에 연결하지 않는다.
      if (subject !== `${person.mode}.${person.id}`) return new Response(null, { status: 409, headers: noStore });
      const time = Date.parse(at);
      if (!Number.isFinite(time) || new Date(time).toISOString() !== at) return new Response(null, { status: 400, headers: noStore });
      row.at = at;
    }
  } else {
    return new Response(null, { status: 404, headers: noStore });
  }

  try {
    await save(row);
    return new Response(null, { status: 204, headers: noStore });
  } catch {
    console.error('기말 실험 방문 또는 답변 저장 실패');
    return new Response(null, { status: 503, headers: noStore });
  }
}

export const config = { path: ['/measure/final/visit', '/measure/final/reply', '/downloads/malddokmu.apk'] };
