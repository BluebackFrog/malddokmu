const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

function load(filename, globals) {
  const { outputText } = ts.transpileModule(readFileSync(require.resolve(filename), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  vm.runInNewContext(outputText, { exports, ...globals }, { filename });
  return exports;
}

test('입력·음성 준비·재생 중에는 전송을 멈추고, 유휴·연결 복구·화면 이탈 때 묶음을 보낸다', async () => {
  const timers = new Map();
  let next = 0;
  let onState, online, cleanup;
  let history = 0, events = 0;
  let offline = false;
  const app = { currentState: 'active', addEventListener: (_, fn) => { onState = fn; return { remove() {} }; } };
  const { useIdleHistorySync } = load('../src/history/useHistorySync.ts', {
    window: { addEventListener: (_, fn) => { online = fn; }, removeEventListener() {} },
    require: id => ({
      react: { useEffect: effect => { cleanup = effect(); } }, 'react-native': { AppState: app },
      './device': {}, '../../webapp/firstWebReply': { syncFirstWebReply: () => { events++; } },
    })[id],
    setTimeout: (fn, delay) => { const id = ++next; timers.set(id, { fn, delay }); return id; },
    clearTimeout: id => timers.delete(id),
  });
  const flush = async () => { if (offline) throw Error('offline'); history++; return false; };
  async function fire() {
    assert.equal(timers.size, 1);
    const [[id, timer]] = timers;
    timers.delete(id);
    await timer.fn();
    return timer.delay;
  }
  useIdleHistorySync(flush, false);
  cleanup();
  useIdleHistorySync(flush, true);
  online();
  assert.equal(timers.size, 0);
  assert.equal(history, 0);
  cleanup();
  useIdleHistorySync(flush, false);
  assert.equal(history, 0);
  offline = true;
  await fire();
  assert.equal(timers.size, 1);
  offline = false;
  online();
  assert.equal(await fire(), 10000);
  assert.equal(history, 1);
  assert.equal(timers.size, 0);
  onState('background');
  assert.equal(history, 2);
  assert.equal(events, 3);
  onState('active');
  assert.equal(timers.size, 1);
  cleanup();
  assert.equal(timers.size, 0);
});

test('첫 답변은 즉시 전송하지 않고 재실행 후에도 원래 방문자와 시각으로 한 번 기록한다', async () => {
  const rows = new Map(), posted = [];
  const browser = { cookie: 'user=a; final_app_v1=test' };
  let offline = true;
  function reopen() {
    return load('../webapp/firstWebReply.ts', {
      document: browser, AbortSignal, localStorage: { getItem: key => rows.get(key), setItem: (key, value) => rows.set(key, value) },
      fetch: async (_url, options) => {
        posted.push(options.headers);
        if (offline) throw Error('offline');
        return { status: 204 };
      },
    });
  }
  let api = reopen();
  api.queueFirstWebReply();
  api.queueFirstWebReply();
  assert.equal(posted.length, 0);
  assert.equal(rows.size, 1);
  await assert.rejects(api.syncFirstWebReply());
  const at = posted[0]['X-Final-Reply-At'];
  offline = false;
  api = reopen();
  browser.cookie = 'user=b; final_app_v1=test';
  await api.syncFirstWebReply();
  browser.cookie = 'user=a; final_app_v1=live';
  await api.syncFirstWebReply();
  assert.equal(posted.length, 1);
  browser.cookie = 'user=a; final_app_v1=test';
  await Promise.all([api.syncFirstWebReply(), api.syncFirstWebReply()]);
  browser.cookie = 'user=a; final_app_v1=test';
  api.queueFirstWebReply();
  await api.syncFirstWebReply();
  assert.equal(posted.length, 2);
  assert.deepEqual(posted.map(headers => [headers['X-Final-Visitor'], headers['X-Final-Reply-At']]), [['test.a', at], ['test.a', at]]);
});


test('기기 환경에 브라우저 쿠키가 없으면 실험 저장이나 네트워크 요청을 시작하지 않는다', async () => {
  const api = load('../webapp/firstWebReply.ts', { document: {}, fetch: () => assert.fail('기기에서 웹 집계 금지') });
  api.queueFirstWebReply();
  await api.syncFirstWebReply();
});
