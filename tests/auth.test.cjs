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
const googleRoute = require('../src/app/api/auth/google-callback+api.ts');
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
            values.forEach((value, index) => {
              const target = rows[row - 1 + index] ??= [];
              value.forEach((cell, offset) => { target[column - 1 + offset] = String(cell).replace(/^'/, ''); });
            });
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
  const context = { PropertiesService: { getScriptProperties: () => ({ getProperty: () => null }) }, Utilities: {
    getUuid: () => crypto.randomUUID(), DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
    computeDigest: (algorithm, value, charset) => Array.from(require('node:crypto').createHash(algorithm).update(value, charset).digest()),
  }, Date: class extends Date {
    static now() { return now ?? Date.now(); }
  } };
  vm.runInNewContext(readFileSync(require.resolve('../backend/apps-script/Code.gs'), 'utf8'), context);
  return { tables, call: input => context.memberAction(book, input), setTime: time => { now = time; } };
}

const verifier = 'b'.repeat(64);
let db, privateKey, publicJwk, kakaoBirth;
let googleClaims;
let googleRevocationStatus;
let appleNonce = '', appleAudience = 'com.malddokmu.app', kakaoApp = 123, kakaoSubject = 456, revoked = false;
before(async () => {
  const signing = await jose.generateKeyPair('ES256', { extractable: true });
  process.env.APPLE_PRIVATE_KEY = await jose.exportPKCS8(signing.privateKey);
  const keys = await jose.generateKeyPair('RS256');
  privateKey = keys.privateKey;
  publicJwk = { ...await jose.exportJWK(keys.publicKey), kid: 'test-key', alg: 'RS256', use: 'sig' };
});
beforeEach(t => {
  delete process.env.EXPO_PUBLIC_SERVICE_EDITION;
  kakaoBirth = {};
  googleClaims = {};
  googleRevocationStatus = 200;
  db = database(); kakaoApp = 123; kakaoSubject = 456; revoked = false; appleAudience = 'com.malddokmu.app';
  Object.assign(process.env, {
    AUTH_SECRET: 'test-secret-only-'.repeat(4), AUTH_PUBLIC_URL: 'https://login.example.test',
    KAKAO_APP_ID: '123', KAKAO_ADMIN_KEY: 'admin-test-only',
    KAKAO_REST_API_KEY: 'web-app-test', KAKAO_CLIENT_SECRET: 'web-secret-test',
    GOOGLE_CLIENT_ID: 'test-web-client', GOOGLE_CLIENT_SECRET: 'test-google-secret',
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
    if (url === 'https://www.googleapis.com/oauth2/v3/certs') return Response.json({ keys: [publicJwk] });
    if (url === 'https://oauth2.googleapis.com/token') {
      assert.equal(options.body.get('grant_type'), 'authorization_code');
      assert.equal(options.body.get('client_id'), 'test-web-client');
      assert.equal(options.body.get('client_secret'), 'test-google-secret');
      assert.equal(options.body.get('redirect_uri'), 'https://login.example.test/api/auth/google-callback');
      assert.equal(options.body.get('code'), 'google-code');
      const id_token = await new jose.SignJWT({
        iss: 'https://accounts.google.com', aud: 'test-web-client', sub: '456', name: '구글 회원', ...googleClaims,
      }).setProtectedHeader({ alg: 'RS256', kid: 'test-key' }).setIssuedAt().setExpirationTime('5m').sign(privateKey);
      return Response.json({ id_token, refresh_token: 'test-google-refresh' });
    }
    if (url === 'https://oauth2.googleapis.com/revoke') {
      assert.equal(options.body.get('token'), 'test-google-refresh');
      revoked = true;
      return googleRevocationStatus === 400 ? Response.json({ error: 'invalid_token' }, { status: 400 })
        : new Response(null, { status: googleRevocationStatus });
    }
    if (url === 'https://kauth.kakao.com/oauth/token') {
      assert.equal(options.body.get('client_id'), 'web-app-test');
      assert.equal(options.body.get('client_secret'), 'web-secret-test');
      assert.equal(options.body.get('redirect_uri'), 'https://login.example.test/api/auth/kakao-callback');
      assert.equal(options.body.get('code'), 'web-code');
      return Response.json({ access_token: 'test-access-token' });
    }
    if (url.endsWith('/access_token_info')) return Response.json({ app_id: kakaoApp, id: kakaoSubject, expires_in: 3600 });
    if (url.endsWith('/v2/user/me')) return Response.json({ id: kakaoSubject, kakao_account: { ...kakaoBirth, profile: { nickname: '가상 회원' } } });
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

test('동의한 양력·음력·윤달 생일로 한국 시각의 정확한 만 60세 생일을 판정한다', () => {
  const { seniorEligibility } = require('../src/server/kakaoAge.ts');
  const solar = { birthyear: '1966', birthday: '1207', birthday_type: 'SOLAR' };
  const midnight = Date.parse('2026-12-07T00:00:00+09:00');
  assert.equal(seniorEligibility(solar, midnight - 1), '2026-12-07');
  assert.equal(seniorEligibility(solar, midnight), 'eligible');
  assert.equal(seniorEligibility({ ...solar, birthyear: '1988' }, midnight), 'under60');
  const lunar = { birthyear: '1956', birthday: '0121', birthday_type: 'LUNAR', is_leap_month: false };
  const lunarMidnight = Date.parse('2016-03-03T00:00:00+09:00');
  assert.equal(seniorEligibility(lunar, lunarMidnight - 1), '2016-03-03');
  assert.equal(seniorEligibility(lunar, lunarMidnight), 'eligible');
  const leap = { birthyear: '2017', birthday: '0501', birthday_type: 'LUNAR', is_leap_month: true };
  const leapMidnight = Date.parse('2077-06-24T00:00:00+09:00');
  assert.equal(seniorEligibility(leap, leapMidnight - 1), '2077-06-24');
  assert.equal(seniorEligibility(leap, leapMidnight), 'eligible');
  for (const profile of [undefined, { age_range: '60~69' }, { ...solar, birthday: undefined },
    { ...solar, birthday: '0230' }, { ...solar, birthyear: '2040' }, { ...solar, birthday_type: undefined },
    { ...lunar, is_leap_month: undefined }, { ...leap, birthday: '0301' }]) {
    assert.equal(seniorEligibility(profile, midnight), '');
  }
});

test('일반 카카오 로그인은 동의가 없어도 가능하고 클라이언트가 전달한 나이는 적용하지 않는다', async () => {
  process.env.EXPO_PUBLIC_SERVICE_EDITION = 'standard';
  kakaoBirth = { age_range: '60~69', birthyear_needs_agreement: true, birthday_needs_agreement: true };
  const { state } = await start('kakao', 'android');
  const member = await auth.completeLogin({ state, verifier, accessToken: 'test-access-token',
    seniorEligibility: 'eligible', birthyear: '1950', freeTurnLimit: 30 });
  assert.equal(member.user.freeTurnLimit, 20);
  assert.equal(member.user.canRequestSeniorConsent, true);
  const apple = await login('apple');
  assert.equal(apple.user.freeTurnLimit, 20);
  assert.equal(apple.user.canRequestSeniorConsent, false);
});

test('기존 카카오 회원은 웹·휴대폰 추가 동의에서 현재 계정의 혜택만 갱신한다', async () => {
  process.env.EXPO_PUBLIC_SERVICE_EDITION = 'standard';
  const previous = await login();
  for (const platform of ['web', 'ios', 'android']) {
    const body = { provider: 'kakao', platform, challenge: await auth.hash(verifier), seniorConsent: true };
    assert.equal((await startRoute.POST(request('auth/start', null, body))).status, 401);
    const startConsent = async () => (await startRoute.POST(request('auth/start', previous.token, body))).json();
    const initial = await startConsent();
    assert.equal(new URL(initial.url).searchParams.get('scope'), 'birthyear,birthday');
    const callback = async (state, args) => new URL(await auth.kakaoCallback(new URLSearchParams({ state, ...args })));
    const cancelled = await callback(initial.state, { error: 'access_denied' });
    assert.equal(cancelled.searchParams.get('cancelled'), '1');
    assert.equal(cancelled.protocol, platform === 'web' ? 'https:' : 'malddokmu:');
    assert.equal((await callback(initial.state, { error: 'invalid_scope' })).searchParams.get('failed'), '1');
    const exchange = async initial => {
      const returnUrl = await callback(initial.state, { code: 'web-code' });
      return completeRoute.POST(request('auth/complete', null, { verifier, ticket: returnUrl.searchParams.get('ticket') }));
    };
    kakaoBirth = { birthyear: '1955', birthday: '1128', birthday_type: 'SOLAR' };
    kakaoSubject = 987;
    assert.equal((await exchange(initial)).status, 401);
    kakaoSubject = 456;
    const updated = await (await exchange(await startConsent())).json();
    assert.equal(updated.user.id, previous.user.id);
    assert.equal(updated.user.freeTurnLimit, 30);
    assert.equal(updated.user.canRequestSeniorConsent, false);
  }
  const rows = JSON.stringify(db.tables.get('회원').rows);
  assert.ok(!rows.includes('1955') && !rows.includes('1128'));
  kakaoBirth = {};
  assert.equal((await login()).user.freeTurnLimit, 20);
});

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

async function googleReturn(state, params) {
  const callback = new URL('https://login.example.test/api/auth/google-callback');
  callback.search = new URLSearchParams({ state, ...params });
  const response = await googleRoute.GET(new Request(callback));
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  return new URL(response.headers.get('location'), callback);
}

test('웹·Android·iOS Google 로그인은 같은 회원과 손님 체험을 공유하고 연결을 해제한다', async () => {
  const kakao = await login();
  const guestHash = await auth.hash('example-google-guest');
  let session;
  for (const platform of ['web', 'android', 'ios']) {
    const initial = await start('google', platform);
    const url = new URL(initial.url);
    assert.equal(url.origin, 'https://accounts.google.com');
    assert.equal(url.searchParams.get('scope'), 'openid profile');
    assert.equal(url.searchParams.get('nonce'), initial.nonce);
    assert.equal(url.searchParams.get('state'), initial.state);
    assert.equal(url.searchParams.get('redirect_uri'), 'https://login.example.test/api/auth/google-callback');
    googleClaims.nonce = initial.nonce;
    const returned = await googleReturn(initial.state, { code: 'google-code' });
    assert.equal(returned.href.split('?')[0], platform === 'web' ? 'https://login.example.test/auth' : 'malddokmu://auth');
    const ticket = returned.searchParams.get('ticket');
    assert.ok(ticket);
    await assert.rejects(auth.completeLogin({ ticket, verifier: 'wrong-device' }), { status: 401 });
    const next = await auth.completeLogin({ ticket, verifier }, guestHash);
    assert.equal(next.user.provider, 'google');
    assert.equal(next.user.name, '구글 회원');
    assert.equal(next.user.freeTurnLimit, 50);
    assert.notEqual(next.user.id, kakao.user.id);
    if (session) assert.equal(session.user.id, next.user.id);
    session = next;
    await assert.rejects(auth.completeLogin({ ticket, verifier }), { status: 409 });
  }
  assert.equal(db.tables.get('체험 계정 연결').rows.filter(row => row[0] === guestHash).length, 1);
  assert.ok(!JSON.stringify(db.tables.get('회원').rows).includes('test-google-refresh'));
  const deletion = request('auth/session', session.token, undefined, 'DELETE');
  googleRevocationStatus = 503;
  await assert.rejects(auth.deleteMember(deletion), { status: 502 });
  googleRevocationStatus = 400;
  await auth.deleteMember(deletion);
  assert.ok(revoked);
  assert.ok(!db.tables.get('회원').rows.some(row => row[0] === session.user.id));
});

test('무료 베타에서 손님 체험을 다 쓴 뒤 Google로 로그인하면 남은 회원 이용분을 기기 간에 공유한다', async () => {
  const guestRoute = require('../src/app/api/trial/guest+api.ts');
  const localRoute = require('../src/app/api/trial/local+api.ts');
  const origin = process.env.AUTH_PUBLIC_URL;
  const post = (path, body, headers) => new Request(origin + '/api/' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
  });
  // 운영과 같은 요청 범위에서 답변 후 예약된 이용 기록까지 실행한다.
  const { AsyncLocalStorage } = require('node:async_hooks');
  const { createRequestScope } = require('expo-server/runtime/index');
  const inRequest = createRequestScope(new AsyncLocalStorage(), req => ({ origin, requestHeaders: req.headers }));
  const play = headers => inRequest(localRoute.POST, post('trial/local', { friend: 'dodam', text: '반가워!' },
    { ...headers, 'X-Malddokmu-Quota': 'after-turn' }));
  const guest = { Origin: origin, 'X-Malddokmu-Guest': '1' };
  const issued = await guestRoute.POST(post('trial/guest', {}, guest));
  const cookie = issued.headers.get('set-cookie').split(';')[0];
  for (let i = 0; i < 20; i++) assert.equal((await play({ ...guest, Cookie: cookie })).status, 200);
  assert.equal((await (await play({ ...guest, Cookie: cookie })).json()).code, 'login_required');

  async function signIn(platform, headers) {
    const initial = await start('google', platform);
    googleClaims.nonce = initial.nonce;
    const returned = await googleReturn(initial.state, { code: 'google-code' });
    const res = await completeRoute.POST(post('auth/complete', { ticket: returned.searchParams.get('ticket'), verifier }, headers));
    assert.equal(res.status, 200);
    return res;
  }
  const browser = await signIn('web', { Origin: origin, 'X-Malddokmu-Browser': '1', Cookie: cookie });
  const web = { Origin: origin, Authorization: 'Bearer ' + (await browser.json()).token,
    Cookie: browser.headers.get('set-cookie').split(';')[0] };
  for (let i = 0; i < 15; i++) assert.equal((await play(web)).status, 200);

  const phone = await signIn('android', { 'X-Malddokmu-Guest': 'native' });
  const app = { Authorization: 'Bearer ' + (await phone.json()).token };
  for (let i = 0; i < 15; i++) assert.equal((await play(app)).status, 200);
  for (const headers of [app, web]) assert.equal((await (await play(headers)).json()).code, 'trial_ended');
});

test('Google 로그인 취소, 잘못된 인증 응답, 미설정 서버에서 회원을 만들지 않는다', async () => {
  const initial = await start('google', 'android');
  assert.equal((await googleReturn(initial.state, { error: 'access_denied' })).href, 'malddokmu://auth?cancelled=1');
  for (const overrides of [{ nonce: 'mismatch' }, { aud: 'other-client' }, { iss: 'other-issuer' }, { azp: 'other-client' }]) {
    googleClaims = { nonce: initial.nonce, ...overrides };
    assert.equal((await googleReturn(initial.state, { code: 'google-code' })).href, 'malddokmu://auth?failed=1');
  }
  await assert.rejects(auth.completeLogin({ state: initial.state, verifier, code: 'google-code' }), { status: 400 });
  assert.ok(!(await googleReturn((await start('kakao')).state, { code: 'google-code' })).searchParams.has('ticket'));
  delete process.env.GOOGLE_CLIENT_SECRET;
  await assert.rejects(start('google'), { status: 503 });
  assert.equal(db.tables.size, 0);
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
  for (let used = 1; used < 50; used++) assert.equal((await local(memberHeaders)).status, 200);
  assert.equal((await (await local(memberHeaders)).json()).code, 'trial_ended');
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

test('웹에서 손님 10회를 만 60세 회원의 30회에 합산하고 마지막 답변도 들을 수 있다', async t => {
  process.env.EXPO_PUBLIC_SERVICE_EDITION = 'standard';
  kakaoBirth = { birthyear: '1956', birthday: '0121', birthday_type: 'LUNAR', is_leap_month: false };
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
  for (let i = 0; i < 20; i++) assert.equal((await play(device)).status, 200);
  assert.equal((await (await play(device)).json()).code, 'login_required');
  const challenge = await start('kakao', 'android');
  const response = await completeRoute.POST(post('/api/auth/complete', device, {
    verifier, state: challenge.state, accessToken: 'test-access-token',
  }));
  assert.equal(response.status, 200);
  const session = await response.json();
  assert.equal(session.guestToken, guestToken);
  const membership = { Authorization: 'Bearer ' + session.token };
  for (let i = 20; i < 50; i++) assert.equal((await play(membership)).status, 200);
  assert.equal((await (await play(membership)).json()).code, 'trial_ended');
  assert.equal((await (await play(device)).json()).code, 'login_required');
});

async function paidRoom(t) {
  const localRoute = require('../src/app/api/trial/local+api.ts');
  const { token, user } = await login();
  const sessionHash = await auth.hash(token);
  const call = (action, data = {}) => db.call({ action, sessionHash, freeBeta: process.env.EXPO_PUBLIC_SERVICE_EDITION !== 'standard', ...data });
  const balance = () => call('billing.status').availableBudgetMilliKrw;
  function purchase() {
    const orderId = crypto.randomUUID(), callbackHash = 'a'.repeat(64);
    const tid = 'T' + orderId.replaceAll('-', '');
    call('billing.begin', { orderId, callbackHash, cid: 'MERCHANT01', channel: 'web' });
    call('billing.bind', { orderId, callbackHash, tid, pc: 'https://online-pay.kakao.com/x', mobile: 'https://online-pay.kakao.com/y' });
    return call('billing.record', { orderId, callbackHash, tid, state: 'paid', refunded: 0 });
  }
  function post(route, path, body, id = crypto.randomUUID(), modern = false) {
    const req = request(path, token, body);
    req.headers.set('X-Malddokmu-Turn', id);
    if (modern) req.headers.set('X-Malddokmu-Quota', 'after-turn');
    return route.POST(req);
  }
  const settings = {
    OPENAI_API_KEY: 'mock', TYPECAST_API_KEY: 'mock', BILLING_KRW_PER_USD: '1000',
    BILLING_TYPECAST_USD_PER_1K_CHARS: '0.1', BILLING_LUNA_INPUT_USD_PER_M: '0.1',
    BILLING_LUNA_WRITE_USD_PER_M: '0.125', BILLING_LUNA_CACHED_USD_PER_M: '0.01',
    BILLING_LUNA_OUTPUT_USD_PER_M: '0.5', BILLING_SEARCH_USD_PER_CALL: '0.01',
  };
  const env = process.env;
  for (const [name, value] of Object.entries(settings)) {
    const before = env[name];
    env[name] = value;
    t.after(() => { if (before === undefined) delete env[name]; else env[name] = before; });
  }
  const freeLimit = call('auth.session').user.freeTurnLimit;
  for (let count = 0; count < freeLimit; count++) {
    call('trial.reserve', { turnId: crypto.randomUUID(), replyHash: 'f'.repeat(64) });
  }
  return {
    call, balance, purchase, user,
    chat: (topic = '말동무', id, modern = false) => post(chatRoute, 'chat', {
      friend: 'hodam', topic, messages: [{ role: 'user', content: '안녕하세요.' }],
    }, id, modern),
    game: () => post(localRoute, 'trial/local', { friend: 'hodam', text: '사과!' }),
    voice: receipt => post(speechRoute, 'tts', { friend: 'hodam', text: receipt.reply, voiceTicket: receipt.voiceTicket }),
  };
}

test('실제 대화 경로에서 유료 분류·검색·압축의 사용량과 캐릭터 음성 글자 수를 정산한다', async t => {
  process.env.EXPO_PUBLIC_SERVICE_EDITION = 'standard';
  const r = await paidRoom(t);
  assert.equal((await (await r.chat()).json()).code, 'payment_required');
  r.purchase();
  r.purchase();
  assert.equal(r.balance(), 4_640_000);
  const source = { type: 'url_citation', url: 'https://www.who.int/example', title: 'WHO' };
  const message = (text, annotations) => ({ type: 'message', content: [{ type: 'output_text', text, annotations }] });
  const queue = [
    [message(JSON.stringify({ category: 'search', text: '산책' }))],
    [{ type: 'web_search_call', status: 'completed' }, message('가'.repeat(80), [source])],
    [message('산책해요🙂.')],
  ];
  const previous = global.fetch;
  let models = 0, voices = 0, loseAck = true, loseReserve = true;
  t.mock.method(global, 'fetch', async (url, options) => {
    if (url === 'https://api.openai.com/v1/responses') {
      assert.match(options.headers['X-Client-Request-Id'], /^[\da-f-]{36}$/);
      models++;
      return Response.json({ id: 'mock-' + models, status: 'completed', output: queue.shift(),
        usage: { input_tokens: 1000, input_tokens_details: { cached_tokens: 500, cache_write_tokens: 100 }, output_tokens: 10 } });
    }
    if (String(url).startsWith('https://api.typecast.ai/')) { voices++; return new Response('mp3'); }
    const result = await previous(url, options);
    if (url === process.env.CHAT_SHEETS_URL) {
      const action = JSON.parse(options.body).action;
      if (loseReserve && action === 'wallet.reserve') { loseReserve = false; throw Error('예약 응답 유실'); }
      if (loseAck && action === 'wallet.settle') { loseAck = false; throw Error('정산 응답 유실'); }
    }
    return result;
  });
  const turnId = crypto.randomUUID();
  const response = await r.chat('건강정보', turnId, true);
  const receipt = await response.json();
  assert.equal(response.status, 200, JSON.stringify(receipt));
  assert.equal(receipt.voiceTicket, 'paid.' + turnId);
  assert.equal(receipt.reply, '산책해요🙂.');
  // 400 일반·500 캐시 읽기·100 캐시 쓰기·10 출력 = 62.5밀리원. 검색 호출만 10,000밀리원 추가.
  const afterChat = 4_640_000 - (63 * 3 + 10_000);
  assert.equal(r.balance(), afterChat);
  assert.equal((await r.chat('건강정보', turnId)).status, 409);
  assert.equal(models, 3);
  const voiceResults = await Promise.all([r.voice(receipt), r.voice(receipt)]);
  assert.deepEqual(voiceResults.map(result => result.status).sort(), [200, 409]);
  assert.equal(voices, 1);
  assert.equal(r.balance(), afterChat - Array.from(receipt.reply).length * 100);
  const beforeGame = r.balance();
  assert.equal((await r.game()).status, 200);
  assert.equal(r.balance(), beforeGame);
});

test('잔액 동시 예약·부족 차단·요청 거절 해제·불명확한 호출 보류와 재충전', async t => {
  process.env.EXPO_PUBLIC_SERVICE_EDITION = 'standard';
  const r = await paidRoom(t);
  r.purchase();
  const id = crypto.randomUUID();
  r.call('wallet.open', { turnId: id, operationId: crypto.randomUUID() });
  const operationId = crypto.randomUUID();
  const hold = { turnId: id, operationId, stage: 'model-1', amount: 2_319_999, rates: {} };
  r.call('wallet.reserve', hold);
  assert.equal(r.balance(), 1);
  assert.throws(() => r.call('wallet.reserve', { ...hold, stage: 'model-2', operationId: crypto.randomUUID() }), { code: 'payment_required' });
  const previous = global.fetch;
  let models = 0, outcome = 429;
  t.mock.method(global, 'fetch', async (url, options) => {
    if (url !== 'https://api.openai.com/v1/responses') return previous(url, options);
    models++;
    if (!outcome) throw Error('응답 유실');
    return new Response(null, { status: outcome });
  });
  assert.equal((await (await r.chat()).json()).code, 'payment_required');
  assert.equal(models, 0);
  const receipt = { operationId, actual: 1000, details: { observed: true } };
  r.call('wallet.settle', receipt);
  r.call('wallet.settle', receipt);
  assert.throws(() => r.call('wallet.settle', { ...receipt, actual: 999 }), { status: 409 });
  assert.equal(r.balance(), 2_319_000);
  assert.equal((await r.chat()).status, 429);
  assert.equal(r.balance(), 2_319_000);
  outcome = 0;
  assert.equal((await r.chat()).status, 502);
  const pending = db.tables.get('유료 API 이용').rows.find(row => row[4] === 'held');
  assert.ok(pending);
  assert.equal(Number(pending[6]), 0);
  assert.equal(r.balance(), 2_319_000 - Number(pending[5]));
  // 운영 대조 시 공급자가 상한을 넘겨 보고해도 회원에게는 예약액까지만 청구한다.
  r.call('wallet.settle', { operationId: pending[3], actual: Number(pending[5]) + 1, details: {} });
  const before = r.balance();
  r.purchase();
  assert.equal(r.balance(), before + 2_320_000);
  delete process.env.BILLING_KRW_PER_USD;
  assert.equal((await r.chat()).status, 503);
  assert.equal(models, 2);
});


test('무료 베타에서는 프로필만 요청하고 생일을 이미 제공한 회원도 연령 확인 없이 이용한다', async t => {
  kakaoBirth = { birthyear: '1950', birthday: '0312', birthday_type: 'SOLAR' };
  const api = global.fetch;
  let profiles = 0;
  t.mock.method(global, 'fetch', async (url, options) => {
    if (String(url).endsWith('/v2/user/me')) {
      profiles++;
      assert.deepEqual(JSON.parse(options.body.get('property_keys')), ['kakao_account.profile']);
    }
    return api(url, options);
  });
  const member = await login();
  assert.equal(profiles, 1);
  assert.equal(member.user.freeTurnLimit, 50);
  assert.equal(member.user.canRequestSeniorConsent, false);
  assert.ok(!db.tables.get('회원').rows[1][8]);
  const challenge = await auth.hash(verifier);
  await assert.rejects(auth.startLogin({ provider: 'kakao', platform: 'web', challenge, seniorConsent: true }), { status: 403 });
});

test('베타 체험 종료 시 구매 잔액이 있어도 AI·음성·원장 차감을 시작하지 않는다', async t => {
  const r = await paidRoom(t);
  r.purchase();
  const before = r.balance();
  for (const modern of [false, true]) {
    const response = await r.chat('말동무', crypto.randomUUID(), modern);
    assert.equal(response.status, 429);
    assert.equal((await response.json()).code, 'trial_ended');
  }
  const voice = await r.voice({ reply: '안녕하세요.', voiceTicket: 'paid.' + crypto.randomUUID() });
  assert.equal(voice.status, 429);
  assert.equal((await voice.json()).code, 'trial_ended');
  assert.equal(r.balance(), before);
  assert.ok(!db.tables.has('유료 API 이용'));
});


test('타입캐스트 인증·이용량·요청 제한을 구분하고 공급자 본문을 노출하지 않는다', async t => {
  const trial = require('../src/server/trial.ts');
  t.mock.method(trial, 'trialOwner', async () => ({ guestHash: 'test' }));
  t.mock.method(trial, 'authorizeVoice', async () => undefined);
  const previous = process.env.TYPECAST_API_KEY;
  process.env.TYPECAST_API_KEY = 'test-only';
  t.after(() => { if (previous === undefined) delete process.env.TYPECAST_API_KEY; else process.env.TYPECAST_API_KEY = previous; });
  const warn = t.mock.method(console, 'warn', () => {});
  let upstream;
  t.mock.method(global, 'fetch', async () => Response.json({ detail: 'private_test_value' }, { status: upstream }));
  for (const [code, status, message] of [[401, 503, /권한/], [403, 503, /권한/], [402, 503, /이용량/], [429, 429, /요청이 많/], [500, 502, /음성을 만들지/]]) {
    upstream = code;
    const response = await speechRoute.POST(request('tts', null, { friend: 'deoksu', text: '안녕', voiceTicket: 'test' }));
    assert.equal(response.status, status);
    const { error } = await response.json();
    assert.match(error, message);
    assert.doesNotMatch(error, /private_test_value/);
  }
  assert.equal(warn.mock.callCount(), 5);
  for (const call of warn.mock.calls) assert.doesNotMatch(JSON.stringify(call.arguments), /private_test_value|test-only|안녕/);
});

test('회원은 시트 응답이 멈춰도 준비된 두 대화와 음성을 전달하고, 뒤에서 이용분을 한 번씩 기록한다', async t => {
  const { warmTurn, preparedAnswer, preparedVoice } = require('../src/server/preparedTurn.ts');
  const sheetsModule = require('../src/server/sheets.ts');
  const { token } = await login();
  const owner = { sessionHash: await auth.hash(token) }, work = [];
  warmTurn(owner, task => work.push(task));
  await Promise.all(work.splice(0).map(task => task()));
  const original = sheetsModule.sheets, calls = [];
  let release;
  const stalled = new Promise(resolve => { release = resolve; });
  t.mock.method(sheetsModule, 'sheets', async (action, data) => {
    calls.push(action);
    if (action === 'trial.receipts') await stalled;
    return original(action, data);
  });
  const send = id => preparedAnswer(owner, id, auth.hash, async () => ({ reply: '반가워요.' }),
    new AbortController().signal, task => work.push(task));
  const ids = [crypto.randomUUID(), crypto.randomUUID()];
  const first = await send(ids[0]);
  const preparation = work.shift()();
  const recording = work.shift()();
  await preparation;
  const hash = await auth.hash(first.reply);
  await preparedVoice(owner, ids[0], hash);
  await assert.rejects(preparedVoice(owner, ids[0], hash), { status: 409 });
  const second = await send(ids[1]);
  assert.equal(second.voiceTicket, 'ready.' + ids[1]);
  await preparedVoice(owner, ids[1], hash);
  assert.equal(calls.includes('auth.session'), false);
  assert.equal(calls.includes('trial.enter'), false);
  release();
  await recording;
  await Promise.all(work.splice(0).map(task => task()));
  const ledger = [...db.tables.values()].find(table => table.rows.some(row => row[2] === 'done'));
  assert.equal(ledger.rows.filter(row => row[2] === 'done').length, 2);
});

test('마지막 손님 이용분은 대화방 입장만으로 예약하지 않고, 재시작과 응답 유실 후 한 번만 확정한다', async t => {
  const { warmTurn, preparedAnswer } = require('../src/server/preparedTurn.ts');
  const sheetsModule = require('../src/server/sheets.ts');
  const owner = { guestHash: await auth.hash(crypto.randomUUID()) }, work = [];
  for (let i = 0; i < 19; i++) db.call({ ...owner, freeBeta: true, action: 'trial.reserve', turnId: crypto.randomUUID(), replyHash: 'f'.repeat(64) });
  warmTurn(owner, task => work.push(task));
  await Promise.all(work.splice(0).map(task => task()));
  const ledger = [...db.tables.values()].find(table => table.rows.some(row => row[2] === 'done'));
  assert.equal(ledger.rows.length, 20);
  const original = sheetsModule.sheets;
  let lost = true, count = 0;
  t.mock.method(sheetsModule, 'sheets', async (action, data) => {
    const response = await original(action, data);
    if (action === 'trial.receipts' && lost) { lost = false; throw Error('확정 응답 유실'); }
    return response;
  });
  const send = () => preparedAnswer(owner, crypto.randomUUID(), auth.hash, async () => { count++; return { reply: '좋아요.' }; },
    new AbortController().signal, task => work.push(task));
  await send();
  await Promise.all(work.splice(0).map(task => task()));
  // 다른 요청에서 저장된 영수증으로 다시 전송해도 완료 행을 늘리지 않는다.
  warmTurn(owner, task => work.push(task));
  await Promise.all(work.splice(0).map(task => task()));
  await assert.rejects(send(), { code: 'login_required' });
  assert.equal(count, 1);
  assert.equal(ledger.rows.filter(row => row[2] === 'done').length, 20);
});

test('대화 취소·로그아웃·다른 세션의 탈퇴 이후에는 준비한 권한을 사용할 수 없다', async () => {
  const { warmTurn, preparedAnswer, preparedVoice, discardPreparation, closePreparedAccount } = require('../src/server/preparedTurn.ts');
  const { token, user } = await login(), second = await login();
  const a = { sessionHash: await auth.hash(token) }, b = { sessionHash: await auth.hash(second.token) };
  const work = [], later = task => work.push(task);
  warmTurn(a, later); warmTurn(b, later);
  await Promise.all(work.splice(0).map(task => task()));
  const send = (owner, id, answer) => preparedAnswer(owner, id, auth.hash, answer, new AbortController().signal, later);
  await assert.rejects(send(a, crypto.randomUUID(), async () => { throw Error('취소'); }), /취소/);
  await Promise.all(work.splice(0).map(task => task()));
  const id = crypto.randomUUID();
  await send(a, id, async () => ({ reply: '안녕하세요.' }));
  await Promise.all(work.splice(0).map(task => task()));
  await discardPreparation(a, true, later);
  await assert.rejects(preparedVoice(a, id, await auth.hash('안녕하세요.')), { status: 401 });
  await closePreparedAccount(user.id);
  await assert.rejects(send(b, crypto.randomUUID(), async () => assert.fail()), { status: 401 });
  await Promise.all(work.splice(0).map(task => task()));
});

test('마지막 이용분을 이미 전송 중이면 중복 전송 없이 확정을 기다려 로그인 안내를 돌려준다', async t => {
  const { preparedAnswer } = require('../src/server/preparedTurn.ts');
  const service = require('../src/server/sheets.ts');
  const owner = { guestHash: await auth.hash(crypto.randomUUID()) };
  for (let i = 0; i < 19; i++) db.call({ ...owner, freeBeta: true, action: 'trial.reserve', turnId: crypto.randomUUID(), replyHash: 'f'.repeat(64) });
  const original = service.sheets, work = [];
  let release, started, attempts = 0;
  const recording = new Promise(resolve => { started = resolve; });
  const hold = new Promise(resolve => { release = resolve; });
  t.mock.method(service, 'sheets', async (action, data) => {
    if (action === 'trial.receipts') { attempts++; started(); await hold; }
    return original(action, data);
  });
  const send = answer => preparedAnswer(owner, crypto.randomUUID(), auth.hash, answer, new AbortController().signal, task => work.push(task));
  await send(async () => ({ reply: '반가워요.' }));
  const saving = Promise.all(work.splice(0).map(task => task()));
  await recording;
  const next = assert.rejects(send(assert.fail), { code: 'login_required' });
  // 다음 요청은 진행 중인 기록을 재사용한다.
  await new Promise(resolve => setTimeout(resolve, 50));
  release();
  await Promise.all([saving, next]);
  assert.equal(attempts, 1);
});

test('이전 시트 버전은 미리 만든 예약을 반납하고 일반 대화 경로를 계속 사용할 수 있다', async t => {
  const { preparedAnswer, LegacyTrialStore } = require('../src/server/preparedTurn.ts');
  const service = require('../src/server/sheets.ts');
  const owner = { guestHash: await auth.hash(crypto.randomUUID()) };
  const calls = [];
  t.mock.method(service, 'sheets', async (action, input) => {
    calls.push(action);
    return db.call({ ...owner, ...input, prepareNext: false, action, freeBeta: true });
  });
  await assert.rejects(preparedAnswer(owner, crypto.randomUUID(), auth.hash, assert.fail,
    new AbortController().signal, assert.fail), LegacyTrialStore);
  assert.deepEqual(calls, ['trial.reserve', 'trial.cancel']);
  const ledger = [...db.tables.values()].find(table => table.rows.some(row => row[2] === 'cancelled'));
  assert.ok(ledger);
});
