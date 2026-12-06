const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const jose = require('jose');

require.extensions['.ts'] = (module, file) => {
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  module._compile(outputText, file);
};
const auth = require('../src/server/auth.ts');
const state = require('../src/auth/state.ts');
const startRoute = require('../src/app/api/auth/start+api.ts');
const completeRoute = require('../src/app/api/auth/complete+api.ts');
const kakaoCallbackRoute = require('../src/app/api/auth/kakao-callback+api.ts');
const sessionRoute = require('../src/app/api/auth/session+api.ts');
const historyRoute = require('../src/app/api/history+api.ts');
const chatRoute = require('../src/app/api/chat+api.ts');
const speechRoute = require('../src/app/api/tts+api.ts');

// 실제 Apps Script 로직에 메모리 시트를 연결한다. 운영 DB·소셜 계정·유료 API는 사용하지 않는다.
function database() {
  const tables = new Map();
  function sheet() {
    const rows = [];
    return {
      rows,
      getLastRow: () => rows.length,
      getLastColumn: () => rows[0]?.length ?? 0,
      appendRow: row => rows.push(row),
      deleteRow: number => rows.splice(number - 1, 1),
      setFrozenRows() {}, setColumnWidths() {},
      getRange(row, column, height, width) {
        const range = {
          getValues: () => rows.slice(row - 1, row - 1 + height).map(values => values.slice(column - 1, column - 1 + width)),
          setValues(values) {
            values.forEach((value, index) => { rows[row - 1 + index] = value.map(cell => String(cell).replace(/^'/, '')); });
            return range;
          },
          setNumberFormat: () => range, setBackground: () => range, setFontColor: () => range, setFontWeight: () => range,
          createTextFinder: value => ({ matchEntireCell: () => ({ findNext() {
            const index = rows.slice(row - 1, row - 1 + height).findIndex(cells => cells[column - 1] === value);
            return index < 0 ? null : { getRow: () => row + index };
          } }) }),
        };
        return range;
      },
    };
  }
  const book = {
    getSheetByName: name => tables.get(name),
    insertSheet(name) { const result = sheet(); tables.set(name, result); return result; },
  };
  let now;
  const context = { Utilities: { getUuid: () => crypto.randomUUID() }, Date: class extends Date {
    static now() { return now ?? Date.now(); }
  } };
  vm.runInNewContext(readFileSync(require.resolve('../backend/apps-script/Code.gs'), 'utf8'), context);
  return { tables, call: input => context.memberAction(book, input), setTime: time => { now = time; } };
}

const verifier = 'b'.repeat(64);
let db, privateKey, publicJwk;
let appleNonce = '', appleAudience = 'com.malddokmu.app', kakaoApp = 123, kakaoSubject = 456, revoked = false;
before(async () => {
  const signing = await jose.generateKeyPair('ES256', { extractable: true });
  process.env.APPLE_PRIVATE_KEY = await jose.exportPKCS8(signing.privateKey);
  const keys = await jose.generateKeyPair('RS256');
  privateKey = keys.privateKey;
  publicJwk = { ...await jose.exportJWK(keys.publicKey), kid: 'test-key', alg: 'RS256', use: 'sig' };
});
beforeEach(t => {
  db = database(); kakaoApp = 123; kakaoSubject = 456; revoked = false; appleAudience = 'com.malddokmu.app';
  Object.assign(process.env, {
    AUTH_SECRET: 'test-secret-only-'.repeat(4), AUTH_PUBLIC_URL: 'https://login.example.test',
    KAKAO_APP_ID: '123', KAKAO_ADMIN_KEY: 'admin-test-only',
    KAKAO_REST_API_KEY: 'web-app-test', KAKAO_CLIENT_SECRET: 'web-secret-test',
    EXPO_PUBLIC_APPLE_LOGIN_ENABLED: 'true',
    APPLE_TEAM_ID: 'TESTTEAM', APPLE_KEY_ID: 'TESTKEY', APPLE_BUNDLE_ID: 'com.malddokmu.app', APPLE_SERVICE_ID: 'com.malddokmu.web',
    CHAT_SHEETS_URL: 'https://sheets.example.test', CHAT_SHEETS_KEY: 'writer-test-only',
  });
  t.mock.method(global, 'fetch', async (url, options) => {
    url = String(url);
    if (url === process.env.CHAT_SHEETS_URL) {
      const body = JSON.parse(options.body);
      assert.equal(body.writer, 'writer-test-only');
      assert.ok(!body.sessionHash || /^[a-f0-9]{64}$/.test(body.sessionHash));
      try { return Response.json(db.call(body)); }
      catch (error) { return Response.json({ ok: false, status: error.status || 502, code: error.code }); }
    }
    if (url === 'https://kauth.kakao.com/oauth/token') {
      assert.equal(options.body.get('client_id'), 'web-app-test');
      assert.equal(options.body.get('client_secret'), 'web-secret-test');
      assert.equal(options.body.get('redirect_uri'), 'https://login.example.test/api/auth/kakao-callback');
      assert.equal(options.body.get('code'), 'web-code');
      return Response.json({ access_token: 'test-access-token' });
    }
    if (url.endsWith('/access_token_info')) return Response.json({ app_id: kakaoApp, id: kakaoSubject, expires_in: 3600 });
    if (url.endsWith('/v2/user/me')) return Response.json({ id: kakaoSubject, kakao_account: { profile: { nickname: '가상 회원' } } });
    if (url.endsWith('/v1/user/unlink')) {
      assert.equal(options.headers.Authorization, 'KakaoAK admin-test-only');
      revoked = true;
      return Response.json({ id: kakaoSubject });
    }
    if (url.endsWith('/auth/token')) {
      assert.equal(options.body.get('grant_type'), 'authorization_code');
      const id_token = await new jose.SignJWT({ nonce: appleNonce }).setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
        .setSubject('456').setIssuer('https://appleid.apple.com').setAudience(appleAudience).setIssuedAt().setExpirationTime('5m').sign(privateKey);
      return Response.json({ id_token, refresh_token: 'private-refresh-token' });
    }
    if (url.endsWith('/auth/keys')) return Response.json({ keys: [publicJwk] });
    if (url.endsWith('/auth/revoke')) {
      assert.equal(options.body.get('token'), 'private-refresh-token');
      revoked = true;
      return new Response(null, { status: 200 });
    }
    assert.fail('Unexpected external request: ' + url);
  });
});

function request(path, token, body, method = 'POST') {
  return new Request('https://login.example.test/api/' + path, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
async function start(provider = 'kakao', platform = 'ios') {
  const login = await auth.startLogin({ provider, platform, challenge: await auth.hash(verifier) });
  appleNonce = login.nonce;
  return login;
}
async function login(provider = 'kakao') {
  const initial = await start(provider);
  return auth.completeLogin({ state: initial.state, verifier, accessToken: 'test-access-token', code: 'test-authorization-code' });
}
function record() {
  return { id: crypto.randomUUID(), conversationId: crypto.randomUUID(), sentAt: new Date().toISOString(),
    friend: 'hodam', topic: '말동무', mode: '일반', status: '완료', prompt: '가상 질문', reply: '가상 답변' };
}

test('등록되지 않은 제공자는 준비 안내, 잘못된 요청은 거절한다', async () => {
  delete process.env.KAKAO_APP_ID;
  const response = await startRoute.POST(request('auth/start', null, { provider: 'kakao', platform: 'ios', challenge: await auth.hash(verifier) }));
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /준비/);
  assert.equal((await startRoute.POST(request('auth/start', null, {}))).status, 400);
});

test('Apple 로그인 준비 중에는 모든 플랫폼의 시작 요청과 이미 발급된 인증 요청만 차단한다', async () => {
  const ios = await start('apple', 'ios');
  appleAudience = 'com.malddokmu.web';
  const web = await start('apple', 'web');
  const form = new URLSearchParams({ state: web.state, code: 'web-code' });
  const ticket = new URL(await auth.appleCallback(form)).searchParams.get('ticket');
  delete process.env.EXPO_PUBLIC_APPLE_LOGIN_ENABLED;
  const challenge = await auth.hash(verifier);
  for (const platform of ['web', 'ios', 'android']) {
    const body = { provider: 'apple', platform, challenge };
    const paused = await startRoute.POST(request('auth/start', null, body));
    assert.equal(paused.status, 503);
    assert.match((await paused.json()).error, /Apple 로그인 준비 중/);
    assert.equal((await startRoute.POST(request('auth/start', null, { ...body, provider: 'kakao' }))).status, 200);
  }
  await assert.rejects(auth.appleCallback(form), /Apple 로그인 준비 중/);
  for (const body of [{ ticket, verifier }, { state: ios.state, verifier, code: 'ios-code' }]) {
    assert.equal((await completeRoute.POST(request('auth/complete', null, body))).status, 503);
  }
});

test('다른 카카오 앱의 토큰·잘못된 검증값·변조된 state·재사용 요청을 거절한다', async () => {
  const initial = await start();
  const body = { state: initial.state, verifier, accessToken: 'test-access-token' };
  kakaoApp = 789;
  assert.equal((await completeRoute.POST(request('auth/complete', null, body))).status, 401);
  kakaoApp = 123;
  assert.equal((await completeRoute.POST(request('auth/complete', null, { ...body, verifier: 'wrong' }))).status, 401);
  assert.equal((await completeRoute.POST(request('auth/complete', null, { ...body, state: 'modified' }))).status, 401);
  const session = await auth.completeLogin(body);
  assert.match(session.token, /^[a-f0-9]{64}$/);
  assert.equal((await completeRoute.POST(request('auth/complete', null, body))).status, 409);
  assert.ok(!JSON.stringify([...db.tables.values()].map(sheet => sheet.rows)).includes(session.token));
});

test('같은 계정은 같은 회원 ID를 쓰고 제공자가 다르면 별도 계정이며 Apple 자격 정보는 암호화한다', async () => {
  const first = await login();
  const next = await login();
  assert.equal(first.user.id, next.user.id);
  assert.notEqual(first.token, next.token);
  const apple = await login('apple');
  assert.notEqual(first.user.id, apple.user.id);
  const members = JSON.stringify(db.tables.get('회원').rows);
  assert.ok(!members.includes('private-refresh-token'));
  assert.equal(db.tables.get('회원').rows.length, 3);
});

test('Apple의 올바른 서명도 nonce 또는 audience가 다르면 거절한다', async () => {
  const initial = await start('apple');
  appleNonce = 'another-request';
  const body = { state: initial.state, verifier, code: 'test-code' };
  assert.equal((await completeRoute.POST(request('auth/complete', null, body))).status, 401);
  appleNonce = initial.nonce;
  appleAudience = 'another-app';
  assert.equal((await completeRoute.POST(request('auth/complete', null, body))).status, 401);
});

for (const provider of ['kakao', 'apple']) {
  test(`웹 ${provider} 로그인은 같은 앱 회원으로 복귀하고 새 탭 복원과 로그아웃을 지원한다`, async () => {
    const native = await login(provider);
    appleAudience = 'com.malddokmu.web';
    const initial = await start(provider, 'web');
    const authorize = new URL(initial.url);
    assert.equal(authorize.hostname, provider === 'kakao' ? 'kauth.kakao.com' : 'appleid.apple.com');
    const callback = new URL(authorize.searchParams.get('redirect_uri'));
    callback.search = new URLSearchParams({ state: initial.state, code: 'web-code' });
    const destination = provider === 'apple' ? await auth.appleCallback(callback.searchParams)
      : (await kakaoCallbackRoute.GET(new Request(callback))).headers.get('location');
    const ticket = new URL(destination).searchParams.get('ticket');
    const exchange = request('auth/complete', null, { ticket, verifier });
    exchange.headers.set('X-Malddokmu-Browser', '1');
    const response = await completeRoute.POST(exchange);
    assert.equal(response.status, 200);
    const session = await response.json();
    assert.equal(session.user.id, native.user.id);
    assert.match(session.token, /^web-/);
    const setCookie = response.headers.get('set-cookie');
    assert.match(setCookie, /HttpOnly; Secure; SameSite=Strict/);
    const headers = { Cookie: setCookie.split(';')[0], 'X-Malddokmu-Browser': '1' };
    const endpoint = 'https://login.example.test/api/auth/session';
    const restored = await sessionRoute.GET(new Request(endpoint, { headers }));
    assert.deepEqual(await restored.json(), session);
    assert.match(restored.headers.get('set-cookie'), /malddokmu_guest=.*HttpOnly/);
    const foreign = new Request(endpoint, { headers: { ...headers, Origin: 'https://other.example.test' } });
    assert.equal((await sessionRoute.GET(foreign)).status, 403);
    assert.equal((await sessionRoute.GET(request('auth/session', session.token, undefined, 'GET'))).status, 401);
    const memberHeaders = { ...headers, Authorization: 'Bearer ' + session.token };
    assert.equal((await sessionRoute.GET(new Request(endpoint, { headers: memberHeaders }))).status, 200);
    const save = request('history', session.token, record());
    save.headers.set('Cookie', headers.Cookie);
    assert.equal((await historyRoute.POST(save)).status, 200);
    const logout = await sessionRoute.POST(new Request(endpoint, { method: 'POST', headers: memberHeaders }));
    assert.equal(logout.status, 200);
    assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
    assert.equal((await sessionRoute.GET(new Request(endpoint, { headers }))).status, 401);
    assert.equal((await sessionRoute.GET(request('auth/session', native.token, undefined, 'GET'))).status, 200);
  });
}

test('업데이트 전 로그인한 회원도 앱을 다시 열면 이 기기의 손님 체험과 한 번만 합산된다', async () => {
  const guestRoute = require('../src/app/api/trial/guest+api.ts');
  const localRoute = require('../src/app/api/trial/local+api.ts');
  const member = await login();
  const begin = request('trial/guest', null, {});
  begin.headers.set('X-Malddokmu-Guest', 'native');
  const { guestToken } = await (await guestRoute.POST(begin)).json();
  const guestHeaders = { 'X-Malddokmu-Guest': 'native', 'X-Malddokmu-Guest-Token': guestToken };
  const local = headers => localRoute.POST(new Request(process.env.AUTH_PUBLIC_URL + '/api/trial/local', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ friend: 'dodam', text: '다음 단어를 말해 봐.' }),
  }));
  assert.equal((await local(guestHeaders)).status, 200);
  const memberHeaders = { Authorization: 'Bearer ' + member.token };
  const restore = () => sessionRoute.GET(new Request(process.env.AUTH_PUBLIC_URL + '/api/auth/session', {
    headers: { ...memberHeaders, ...guestHeaders },
  }));
  assert.equal((await (await restore()).json()).guestToken, guestToken);
  assert.equal((await restore()).status, 200);
  assert.equal((await (await local(guestHeaders)).json()).code, 'login_required');
  for (let used = 1; used < 30; used++) assert.equal((await local(memberHeaders)).status, 200);
  assert.equal((await (await local(memberHeaders)).json()).code, 'payment_required');
});

test('카카오 웹 인증 취소는 로그인 화면으로 복귀하고 잘못된 콜백에서는 티켓을 발급하지 않는다', async () => {
  const initial = await start('kakao', 'web');
  const callback = new URL('https://login.example.test/api/auth/kakao-callback');
  callback.search = new URLSearchParams({ state: initial.state, error: 'access_denied' });
  assert.equal((await kakaoCallbackRoute.GET(new Request(callback))).headers.get('location'), 'https://login.example.test/auth?cancelled=1');
  callback.search = '';
  assert.equal((await kakaoCallbackRoute.GET(new Request(callback))).headers.get('location'), '/auth?failed=1');
});

test('Android Apple 콜백의 티켓은 시작한 기기에서만 한 번 교환할 수 있다', async () => {
  appleAudience = 'com.malddokmu.web';
  const initial = await start('apple', 'android');
  assert.equal(new URL(initial.url).searchParams.get('redirect_uri'), 'https://login.example.test/api/auth/apple-callback');
  const destination = await auth.appleCallback(new URLSearchParams({ state: initial.state, code: 'test-code' }));
  const ticket = new URL(destination).searchParams.get('ticket');
  assert.ok(destination.startsWith('malddokmu://auth?ticket='));
  assert.equal((await completeRoute.POST(request('auth/complete', null, { ticket, verifier: 'another-device' }))).status, 401);
  const session = await auth.completeLogin({ ticket, verifier });
  assert.equal(session.user.provider, 'apple');
  assert.equal((await completeRoute.POST(request('auth/complete', null, { ticket, verifier }))).status, 409);
});

test('대화 소유자는 세션으로 결정하며 무인증·로그아웃·만료 세션을 차단한다', async () => {
  assert.equal((await chatRoute.POST(request('chat', null, {}))).status, 401);
  const session = await login();
  const row = record();
  assert.equal((await historyRoute.POST(request('history', session.token, { ...row, userId: 'forged' }))).status, 200);
  assert.equal(db.tables.get('대화 기록').rows[1][1], session.user.id);
  assert.equal((await sessionRoute.GET(request('auth/session', session.token, undefined, 'GET'))).status, 200);
  await sessionRoute.POST(request('auth/session', session.token));
  assert.equal((await historyRoute.POST(request('history', session.token, record()))).status, 401);
  const next = await login();
  db.tables.get('로그인 세션').rows[1][2] = String(Date.now() - 1);
  assert.equal((await sessionRoute.GET(request('auth/session', next.token, undefined, 'GET'))).status, 401);
});

test('하루 한도는 같은 회원의 기기가 공유하며 음성과 대화는 따로 세고 한국 자정에 갱신한다', async t => {
  const services = { chat: 0, tts: 0 };
  const regularFetch = global.fetch;
  t.mock.method(global, 'fetch', async (url, options) => {
    if (url === 'https://api.openai.com/v1/responses') {
      services.chat++;
      return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: '반가워요.' }] }] });
    }
    if (String(url).startsWith('https://api.typecast.ai/')) { services.tts++; return new Response('audio'); }
    return regularFetch(url, options);
  });
  const settings = { CHAT_DAILY_LIMIT: '2', TTS_DAILY_LIMIT: '1', OPENAI_API_KEY: 'local-test', TYPECAST_API_KEY: 'local-test' };
  for (const [key, value] of Object.entries(settings)) {
    const previous = process.env[key];
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
    process.env[key] = value;
  }
  const a = await login(), b = await login();
  const today = new Date();
  const midnightKorea = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + 1, 15);
  db.setTime(midnightKorea - 1000);
  const chat = (token, content = '안녕하세요?') => chatRoute.POST(request('chat', token, {
    friend: 'boksil', topic: '말동무', messages: [{ role: 'user', content }],
  }));
  const speak = token => speechRoute.POST(request('tts', token, { friend: 'boksil', text: '반가워요.' }));
  assert.equal((await chatRoute.POST(request('chat', a.token, {}))).status, 400);
  assert.equal((await chat(a.token, '나는 큰 병을 아는 적은 없어.')).status, 200);
  assert.equal(services.chat, 0);
  assert.equal(db.tables.has('회원별 이용 횟수'), false);
  const concurrent = await Promise.all([chat(a.token), chat(b.token), chat(a.token)]);
  assert.deepEqual(concurrent.map(r => r.status).sort(), [200, 200, 429]);
  const chatLimit = await concurrent.find(r => r.status === 429).json();
  assert.equal(chatLimit.code, 'daily_limit');
  assert.match(chatLimit.error, /내일/);
  assert.equal((await speak(b.token)).status, 200);
  const capped = await speak(a.token);
  assert.equal(capped.status, 429);
  assert.match((await capped.json()).error, /글로/);
  assert.deepEqual(services, { chat: 2, tts: 1 });
  kakaoSubject = 987;
  const other = await login();
  assert.equal((await speak(other.token)).status, 409);
  assert.equal((await chat(other.token)).status, 200);
  assert.equal((await speak(other.token)).status, 200);
  const rows = db.tables.get('회원별 이용 횟수').rows;
  assert.equal(rows.length, 3);
  db.setTime(midnightKorea);
  assert.equal((await chat(a.token)).status, 200);
  assert.deepEqual(Array.from(rows.find(row => row[0] === a.user.id)).slice(2), ['1', '0']);
  assert.equal((await sessionRoute.DELETE(request('auth/session', a.token, undefined, 'DELETE'))).status, 200);
  assert.deepEqual(rows.slice(1).map(row => row[0]), [other.user.id]);
  assert.equal((await chat(b.token)).status, 401);
  assert.equal(services.chat, 4);
  process.env.CHAT_DAILY_LIMIT = '잘못된 값';
  assert.equal((await chat(other.token)).status, 503);
  assert.equal(services.chat, 4);
  delete process.env.CHAT_DAILY_LIMIT;
  assert.equal((await chat(other.token)).status, 200);
  assert.equal(services.chat, 5);
  assert.deepEqual(Array.from(rows[1]).slice(2), ['1', '1']);
});

for (const provider of ['kakao', 'apple']) {
  test(`${provider} 탈퇴는 연결과 해당 회원 기록·모든 세션을 삭제하고 재요청에도 성공한다`, async () => {
    const session = await login(provider);
    const otherSession = await login(provider);
    await historyRoute.POST(request('history', session.token, record()));
    kakaoSubject = 987;
    const otherMember = await login();
    await historyRoute.POST(request('history', otherMember.token, record()));
    const deleting = await sessionRoute.DELETE(request('auth/session', session.token, undefined, 'DELETE'));
    assert.equal(deleting.status, 200);
    assert.equal(revoked, true);
    assert.equal(db.tables.get('회원').rows.length, 2);
    assert.equal(db.tables.get('대화 기록').rows.length, 2);
    assert.equal(db.tables.get('대화 기록').rows[1][1], otherMember.user.id);
    assert.equal((await sessionRoute.GET(request('auth/session', otherSession.token, undefined, 'GET'))).status, 401);
    assert.equal((await sessionRoute.DELETE(request('auth/session', session.token, undefined, 'DELETE'))).status, 200);
  });
}

test('삭제가 끊기면 새 대화 저장을 막고 재인증 뒤 탈퇴를 계속한다', async () => {
  const session = await login();
  const digest = await auth.hash(session.token);
  db.call({ action: 'auth.delete.prepare', sessionHash: digest });
  assert.equal((await historyRoute.POST(request('history', session.token, record()))).status, 401);
  const resumed = await login();
  assert.equal(resumed.user.deleting, true);
  assert.equal((await sessionRoute.DELETE(request('auth/session', resumed.token, undefined, 'DELETE'))).status, 200);
});

test('계정을 바꾼 뒤 늦게 도착한 이전 계정의 오류는 새 로그인을 끝내지 않는다', () => {
  state.setSession({ user: { id: 'member-b' }, token: 'b'.repeat(64), expiresAt: Date.now() + 60000 });
  state.invalidateSession('Bearer ' + 'a'.repeat(64));
  assert.equal(state.getSession().user.id, 'member-b');
  assert.throws(() => state.sessionHeaders('member-a'));
  state.invalidateSession('Bearer ' + 'b'.repeat(64));
  assert.equal(state.getSession(), null);
});

test('손님과 회원이 같은 AI·음성을 쓰며, 로그인 후 사용분과 마지막 음성이 보존된다', async t => {
  const guestRoute = require('../src/app/api/trial/guest+api.ts');
  const localRoute = require('../src/app/api/trial/local+api.ts');
  const origin = process.env.AUTH_PUBLIC_URL;
  const guestHeaders = { 'X-Malddokmu-Guest': '1', Origin: origin };
  const api = (path, body, headers) => new Request(origin + '/api/' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
  });
  const calls = { ai: 0, voice: 0 };
  let failNext = true;
  const otherFetch = global.fetch;
  t.mock.method(global, 'fetch', async (url, options) => {
    if (String(url) === 'https://api.openai.com/v1/responses') {
      calls.ai++;
      if (failNext) { failNext = false; return new Response(null, { status: 502 }); }
      return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: '반가워유.' }] }] });
    }
    if (String(url).startsWith('https://api.typecast.ai/')) {
      assert.equal(JSON.parse(options.body).voice_id, 'tc_68662745779b66ba84fc4d84');
      calls.voice++;
      return new Response('test-mp3');
    }
    return otherFetch(url, options);
  });
  for (const key of ['OPENAI_API_KEY', 'TYPECAST_API_KEY']) {
    const previous = process.env[key];
    process.env[key] = 'test-value';
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  }

  const launch = () => guestRoute.POST(api('trial/guest', {}, guestHeaders));
  const spoof = await guestRoute.POST(api('trial/guest', {}, { ...guestHeaders, Origin: 'https://other.test' }));
  assert.equal(spoof.status, 403);
  const startGuest = await launch();
  assert.equal(startGuest.status, 204);
  assert.match(startGuest.headers.get('set-cookie'), /HttpOnly/);
  const cookie = startGuest.headers.get('set-cookie').split(';')[0];
  const guest = { ...guestHeaders, Cookie: cookie };
  assert.equal((await guestRoute.POST(api('trial/guest', {}, guest))).headers.has('set-cookie'), false);

  const chat = headers => chatRoute.POST(api('chat', {
    friend: 'hodam', topic: '말동무', messages: [{ role: 'user', content: '안녕' }],
  }, headers));
  const word = headers => localRoute.POST(api('trial/local', { friend: 'hodam', text: '이어 주셔유.' }, headers));
  const voice = (headers, receipt, text) => speechRoute.POST(api('tts', {
    friend: 'hodam', voiceTicket: receipt.voiceTicket, text,
  }, headers));
  assert.equal((await chat(guestHeaders)).status, 401);
  assert.equal((await chat(guest)).status, 502);
  assert.equal((await chat(guest)).status, 200);
  for (let count = 2; count < 10; count++) assert.equal((await word(guest)).status, 200);
  const last = await chat(guest);
  const receipt = await last.json();
  assert.equal(receipt.reply, '반가워유.');
  assert.equal(receipt.exhausted, true);
  const otherGuest = { ...guestHeaders, Cookie: (await launch()).headers.get('set-cookie').split(';')[0] };
  assert.notEqual((await voice(otherGuest, receipt, receipt.reply)).status, 200);
  assert.notEqual((await voice(guest, receipt, '다른 대사')).status, 200);
  assert.equal((await voice(guest, receipt, receipt.reply)).status, 200);
  assert.notEqual((await voice(guest, receipt, receipt.reply)).status, 200);
  const blocked = await chat(guest);
  assert.equal(blocked.status, 429);
  assert.equal((await blocked.json()).code, 'login_required');
  assert.deepEqual(calls, { ai: 3, voice: 1 });
  assert.equal(db.tables.has('대화 기록'), false);

  const initial = await start('kakao', 'web');
  const redirect = await auth.kakaoCallback(new URLSearchParams({ state: initial.state, code: 'web-code' }));
  const exchange = await completeRoute.POST(api('auth/complete', { verifier, ticket: new URL(redirect).searchParams.get('ticket') },
    { Origin: origin, Cookie: cookie, 'X-Malddokmu-Browser': '1' }));
  assert.equal(exchange.status, 200);
  const member = { Authorization: 'Bearer ' + (await exchange.json()).token, Origin: origin,
    Cookie: exchange.headers.get('set-cookie').split(';')[0] };
  const signedInGuest = { ...guest, Cookie: cookie + '; ' + member.Cookie };
  for (const response of [await guestRoute.POST(api('trial/guest', {}, signedInGuest)), await word(signedInGuest)]) {
    assert.equal(response.status, 409);
    assert.equal((await response.json()).code, 'member_session');
  }
  // 같은 카카오 회원이 다른 기기에서 이어 보내도 남은 체험은 공유한다.
  const anotherDevice = { Authorization: 'Bearer ' + (await login()).token };
  for (let count = 11; count < 30; count++) {
    assert.equal((await word(count % 2 ? member : anotherDevice)).status, 200);
  }
  const memberLast = await (await chat(anotherDevice)).json();
  assert.equal(memberLast.exhausted, true);
  assert.equal((await voice(member, memberLast, memberLast.reply)).status, 200);
  const pay = await word(member);
  assert.equal(pay.status, 429);
  assert.equal((await pay.json()).code, 'payment_required');
  assert.equal((await word(guest)).status, 429);
  assert.deepEqual(calls, { ai: 4, voice: 2 });
});

test('모바일 손님 자격 정보를 재사용하고 카카오 네이티브 로그인 시 같은 체험으로 연결한다', async () => {
  const guestRoute = require('../src/app/api/trial/guest+api.ts');
  const localRoute = require('../src/app/api/trial/local+api.ts');
  const native = { 'X-Malddokmu-Guest': 'native' };
  const post = (path, headers, body = {}) => new Request(process.env.AUTH_PUBLIC_URL + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
  });
  const begin = headers => guestRoute.POST(post('/api/trial/guest', headers));
  assert.equal((await begin({ ...native, Origin: process.env.AUTH_PUBLIC_URL })).status, 403);
  const issued = await begin(native);
  assert.equal(issued.headers.has('Set-Cookie'), false);
  const { guestToken } = await issued.json();
  assert.ok(guestToken);
  const device = { ...native, 'X-Malddokmu-Guest-Token': guestToken };
  assert.equal((await (await begin(device)).json()).guestToken, guestToken);
  const play = headers => localRoute.POST(post('/api/trial/local', headers, { friend: 'dodam', text: '이어 봐유.' }));
  assert.equal((await play({ ...native, 'X-Malddokmu-Guest-Token': 'invalid' })).status, 401);
  assert.equal((await play({ 'X-Malddokmu-Guest': '1', Cookie: 'malddokmu_guest=' + guestToken })).status, 401);
  for (let i = 0; i < 10; i++) assert.equal((await play(device)).status, 200);
  assert.equal((await (await play(device)).json()).code, 'login_required');
  const challenge = await start('kakao', 'android');
  const response = await completeRoute.POST(post('/api/auth/complete', device, {
    verifier, state: challenge.state, accessToken: 'test-access-token',
  }));
  assert.equal(response.status, 200);
  const session = await response.json();
  assert.equal(session.guestToken, guestToken);
  const membership = { Authorization: 'Bearer ' + session.token };
  for (let i = 10; i < 30; i++) assert.equal((await play(membership)).status, 200);
  assert.equal((await (await play(membership)).json()).code, 'payment_required');
  assert.equal((await (await play(device)).json()).code, 'login_required');
});
