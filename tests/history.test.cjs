const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

require.extensions['.ts'] = (module, file) => {
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  module._compile(outputText, file);
};
const { POST } = require('../src/app/api/history+api.ts');
const token = 'a'.repeat(64);
const item = {
  id: crypto.randomUUID(), conversationId: crypto.randomUUID(), sentAt: new Date().toISOString(),
  friend: 'hodam', topic: '말동무', mode: '일반', status: '완료', prompt: '=그대로', reply: '반가워유.',
};
function send(body, auth = token) {
  return POST(new Request('http://localhost/api/history', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + auth },
    body: JSON.stringify(body),
  }));
}

test('쓰기 허용 필드, 회원 토큰 분리, 실제 저장 확인', async t => {
  t.mock.method(global, 'fetch', async (_url, options) => {
    const { writer, row, sessionHash, action } = JSON.parse(options.body);
    assert.equal(writer, 'only-for-test');
    assert.equal(row.length, 10);
    assert.match(sessionHash, /^[0-9a-f]{64}$/);
    assert.notEqual(sessionHash, token);
    assert.equal(row[1], '');
    assert.equal(action, 'history.append');
    assert.equal(row[8], '=그대로');
    assert.ok(!row.includes(token));
    return Response.json({ ok: true, saved: true });
  });
  process.env.CHAT_SHEETS_URL = 'https://script.invalid/test';
  process.env.CHAT_SHEETS_KEY = 'only-for-test';
  assert.equal((await send(item, '')).status, 401);
  assert.equal((await send({ ...item, reply: '' })).status, 400);
  assert.deepEqual(await (await send(item)).json(), { saved: true });
  global.fetch.mock.mockImplementation(async () => Response.json({ saved: false }));
  assert.equal((await send(item)).status, 502);
});

test('대화 서버가 수락한 160자 이모지 발화는 같은 길이 기준으로 기록한다', async t => {
  t.mock.method(global, 'fetch', async () => Response.json({ ok: true, saved: true }));
  process.env.CHAT_SHEETS_URL = 'https://script.invalid/test';
  process.env.CHAT_SHEETS_KEY = 'only-for-test';
  const prompt = '가'.repeat(159) + '🌱';
  assert.equal((await send({ ...item, prompt })).status, 200);
  assert.equal((await send({ ...item, prompt: prompt + '요' })).status, 400);
});

test('시트에 같은 기록을 재전송해도 한 번만 입력하고 수식 형태의 원문을 문자로 저장', () => {
  const ctx = {};
  vm.runInNewContext(readFileSync(require.resolve('../backend/apps-script/Code.gs'), 'utf8'), ctx);
  const rows = [];
  const sheet = {
    getLastRow: () => rows.length + 1,
    getRange: () => ({
      createTextFinder: id => ({ matchEntireCell: () => ({ findNext: () => rows.find(r => r[0] === id) }) }),
      setNumberFormat: () => ({ setValues: ([row]) => rows.push(row) }),
    }),
  };
  ctx.storeRow(sheet, ['example', '=그대로']);
  ctx.storeRow(sheet, ['example', '=그대로']);
  assert.equal(rows.length, 1);
  assert.equal(rows[0][1], "'=그대로");
});
