const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const { randomUUID } = require('node:crypto');
const ts = require('typescript');

require.extensions['.ts'] = (module, file) => {
  module._compile(ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, file);
};
const auth = require('../src/server/auth.ts');
const ready = require('../src/app/api/billing/ready+api.ts');
const status = require('../src/app/api/billing/status+api.ts');
const callback = require('../src/app/api/billing/callback+api.ts');
const reconcile = require('../src/app/api/billing/reconcile+api.ts');
const origin = 'https://example.test';
const orderId = randomUUID();

// 실제 주문/잔액 스크립트를 메모리 시트에 연결한다. 서버와 공급자 HTTP 호출은 모두 가로챈다.
function database() {
  const sheets = new Map();
  const book = {
    getSheetByName: name => sheets.get(name),
    insertSheet(name) {
      const rows = [];
      const sheet = {
        appendRow: row => rows.push(row), getLastRow: () => rows.length, getLastColumn: () => rows[0]?.length || 0,
        setFrozenRows() {}, setColumnWidths() {}, deleteRow: number => rows.splice(number - 1, 1),
        getRange(row, col, height, width) {
          const range = {
            getValues: () => rows.slice(row - 1, row - 1 + height).map(cells => cells.slice(col - 1, col - 1 + width)),
            setValues(values) { for (const [index, cells] of values.entries()) rows[row - 1 + index] = [...cells]; return range; },
            setFontColor: () => range, setFontWeight: () => range, setNumberFormat: () => range, setBackground: () => range,
          };
          return range;
        },
      };
      sheets.set(name, sheet);
      return sheet;
    },
  };
  const context = { Utilities: { getUuid: randomUUID } };
  runInNewContext(readFileSync(require.resolve('../backend/apps-script/Code.gs'), 'utf8'), context);
  return input => context.memberAction(book, input);
}

function request(headers, data) {
  return new Request(origin + '/api/billing', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(data),
  });
}

async function fixture(t, mode = 'live') {
  const call = database();
  const settings = {
    OPENAI_API_KEY: 'offline-ai', TYPECAST_API_KEY: 'offline-voice', BILLING_KRW_PER_USD: '1400',
    BILLING_TYPECAST_USD_PER_1K_CHARS: '0.1',
    AUTH_SECRET: 'offline-auth-secret'.repeat(3), AUTH_PUBLIC_URL: origin,
    CHAT_SHEETS_URL: 'https://db.example.test', CHAT_SHEETS_KEY: 'offline-writer',
    EXPO_PUBLIC_SERVICE_EDITION: 'standard',
    KAKAOPAY_MODE: mode, KAKAOPAY_CID: mode === 'test' ? 'TC0ONETIME' : 'MERCHANT01', KAKAOPAY_SECRET_KEY: 'offline-provider',
    KAKAOPAY_RECONCILE_KEY: 'reconciliation-for-offline-tests-only',
  };
  Object.assign(process.env, settings);
  delete process.env.KAKAOPAY_ANDROID_SIDELOAD_ENABLED;
  async function login(subject) {
    const token = auth.randomToken(), expiresAt = Date.now() + 3600000;
    const result = call({ action: 'auth.login', sessionHash: await auth.hash(token), expiresAt, nonce: randomUUID(),
      identity: { provider: 'kakao', subject, name: '회원', credential: '' } });
    const web = await auth.browserLoginResponse({ token, expiresAt, user: result.user });
    return { native: { Authorization: 'Bearer ' + token }, web: { Authorization: 'Bearer ' + (await web.json()).token,
      Cookie: web.headers.get('set-cookie').split(';')[0], Origin: origin } };
  }
  const first = await login('one'), second = await login('two');
  const provider = { ready: 0, approve: 0, status: 'READY', refunded: 0, total: 2900, override: {} };
  t.mock.method(global, 'fetch', async (url, options) => {
    const data = JSON.parse(options.body);
    if (url === settings.CHAT_SHEETS_URL) {
      assert.equal(data.writer, 'offline-writer');
      try { return Response.json(call(data)); }
      catch (error) { return Response.json({ ok: false, status: error.status || 502 }); }
    }
    assert.ok(String(url).startsWith('https://open-api.kakaopay.com/online/v1/payment/'));
    assert.equal(options.headers.Authorization, 'SECRET_KEY offline-provider');
    assert.equal(data.cid, settings.KAKAOPAY_CID);
    if (url.endsWith('/ready')) {
      ++provider.ready;
      assert.equal(data.total_amount, 2900);
      assert.equal(data.tax_free_amount, 0);
      provider.order = data;
      return Response.json({ tid: 'T0000000000000000001', next_redirect_pc_url: 'https://online-payment.kakaopay.com/pay',
        next_redirect_mobile_url: 'https://online-payment.kakaopay.com/mobile' });
    }
    if (url.endsWith('/approve')) {
      ++provider.approve;
      assert.equal(data.pg_token, 'provider-token');
      assert.equal(data.partner_order_id, orderId);
      assert.equal(data.partner_user_id, provider.order.partner_user_id);
      provider.status = 'SUCCESS_PAYMENT';
      if (provider.loseResponse) throw new Error('Lost response after charge');
      return Response.json({ tid: data.tid });
    }
    assert.ok(url.endsWith('/order'));
    return Response.json({ cid: data.cid, tid: data.tid, partner_order_id: provider.order.partner_order_id,
      partner_user_id: provider.order.partner_user_id, status: provider.status, amount: { total: provider.total },
      canceled_amount: { total: provider.refunded }, ...provider.override });
  });
  return { provider, first, second, begin: (headers = first.web) => ready.POST(request(headers, { orderId })),
    lookup: (headers = first.web, id = orderId) => status.POST(request(headers, { orderId: id })),
    finish: async (kind = 'approval') => {
      const url = new URL(provider.order[kind + '_url']);
      if (kind === 'approval') url.searchParams.set('pg_token', 'provider-token');
      return callback.GET(new Request(url));
    } };
}

test('웹 결제 준비는 같은 주문을 재사용하고 회원·출처·직접 배포 설정을 검사한다', async t => {
  const f = await fixture(t);
  assert.equal((await f.begin({ ...f.first.web, Origin: 'https://other.test' })).status, 403);
  assert.equal((await f.begin(f.first.native)).status, 403);
  assert.equal((await f.begin()).status, 200);
  assert.equal((await f.begin()).status, 200);
  assert.equal(f.provider.ready, 1);
  delete process.env.BILLING_KRW_PER_USD;
  assert.equal((await f.begin()).status, 503);
  process.env.BILLING_KRW_PER_USD = '1400';
  assert.equal((await f.begin(f.second.web)).status, 401);
  assert.equal((await f.lookup(f.second.web)).status, 401);
  assert.equal((await (await f.lookup()).json()).availableBudgetMilliKrw, 0);
  const bad = new URL(f.provider.order.approval_url);
  bad.searchParams.set('key', '0'.repeat(64));
  bad.searchParams.set('pg_token', 'provider-token');
  assert.equal((await callback.GET(new Request(bad))).status, 401);
  assert.equal(f.provider.approve, 0);
});

test('응답 유실·중복 승인에도 한 번만 충전하고 부분 및 전체 취소를 누계에 반영한다', async t => {
  const f = await fixture(t);
  await f.begin();
  f.provider.loseResponse = true;
  const [first, second] = await Promise.all([f.finish(), f.finish()]);
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(f.provider.approve, 1);
  assert.equal((await (await f.lookup()).json()).availableBudgetMilliKrw, 2320000);
  f.provider.override = { canceled_amount: undefined };
  assert.equal((await (await f.lookup()).json()).availableBudgetMilliKrw, 2320000);
  f.provider.override = {};
  f.provider.status = 'PART_CANCEL_PAYMENT';
  f.provider.refunded = 1000;
  assert.equal((await (await f.lookup()).json()).availableBudgetMilliKrw, 1520000);
  f.provider.status = 'SUCCESS_PAYMENT';
  f.provider.refunded = 0;
  assert.equal((await (await f.lookup()).json()).availableBudgetMilliKrw, 1520000);
  f.provider.status = 'CANCEL_PAYMENT';
  f.provider.refunded = 2900;
  assert.equal((await reconcile.POST(request({}, { orderId }))).status, 403);
  const admin = { Authorization: 'Bearer ' + process.env.KAKAOPAY_RECONCILE_KEY };
  assert.deepEqual(await (await reconcile.POST(request(admin, { orderId }))).json(), { orderId, state: 'paid', refunded: 2900 });
  assert.equal((await (await f.lookup()).json()).availableBudgetMilliKrw, 0);
});

test('취소·실패 복귀나 확인되지 않은 거래/금액으로 충전하지 않는다', async t => {
  const f = await fixture(t);
  await f.begin();
  await f.finish('cancel');
  await f.finish('fail');
  assert.equal((await f.begin()).status, 409);
  assert.equal((await (await f.lookup()).json()).state, 'failed');
  assert.equal(f.provider.approve, 0);
  assert.equal((await (await f.lookup()).json()).availableBudgetMilliKrw, 0);
  f.provider.total = 290;
  f.provider.status = 'SUCCESS_PAYMENT';
  assert.equal((await f.lookup()).status, 502);
  f.provider.total = 2900;
  f.provider.override = { partner_user_id: 'wrong-member' };
  assert.equal((await f.lookup()).status, 502);
  f.provider.override = {};
  f.provider.status = 'QUIT_PAYMENT';
  const confirmed = await (await f.lookup()).json();
  assert.equal(confirmed.state, 'failed');
  assert.equal(confirmed.availableBudgetMilliKrw, 0);
});

test('테스트 CID는 실제 잔액을 늘리지 않고 필수 가맹점 설정이 없으면 준비를 중단한다', async t => {
  const f = await fixture(t, 'test');
  process.env.KAKAOPAY_ANDROID_SIDELOAD_ENABLED = 'true';
  assert.equal((await f.begin(f.first.native)).status, 200);
  const receipt = await f.finish();
  assert.match(await receipt.text(), /테스트 결제/);
  const account = await (await f.lookup()).json();
  assert.equal(account.testPayment, true);
  assert.equal(account.availableBudgetMilliKrw, 0);
  delete process.env.KAKAOPAY_SECRET_KEY;
  assert.equal((await f.begin()).status, 503);
  assert.equal(f.provider.ready, 1);
});


test('가맹 설정이 있어도 무료 베타에서는 결제 준비와 승인을 요청하지 않는다', async t => {
  const f = await fixture(t);
  delete process.env.EXPO_PUBLIC_SERVICE_EDITION;
  assert.equal((await f.begin()).status, 403);
  assert.equal((await callback.GET(new Request(origin + '/api/billing/callback'))).status, 403);
  assert.equal(f.provider.ready, 0);
  assert.equal(f.provider.approve, 0);
});
