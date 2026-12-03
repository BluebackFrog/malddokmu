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
const sessionRoute = require('../src/app/api/auth/session+api.ts');
const historyRoute = require('../src/app/api/history+api.ts');
const chatRoute = require('../src/app/api/chat+api.ts');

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
          createTextFinder: id => ({ matchEntireCell: () => ({ findNext: () => rows.slice(1).find(value => value[0] === id) }) }),
        };
        return range;
      },
    };
  }
  const book = {
    getSheetByName: name => tables.get(name),
    insertSheet(name) { const result = sheet(); tables.set(name, result); return result; },
  };
  const context = { Utilities: { getUuid: () => crypto.randomUUID() } };
  vm.runInNewContext(readFileSync(require.resolve('../backend/apps-script/Code.gs'), 'utf8'), context);
  return { tables, call: input => context.memberAction(book, input) };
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
      catch (error) { return Response.json({ ok: false, status: error.status || 502 }); }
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
