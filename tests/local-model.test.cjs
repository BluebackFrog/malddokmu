const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

const filename = require.resolve('../src/localModel.ts');
const { outputText } = ts.transpileModule(readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const config = { baseUrl: 'http://127.0.0.1:8085/v1', model: 'test-model' };
const turn = { friend: 'boksil', message: '오늘 산책했어요.' };

function loadModel(fetch, env = {}, timers = { setTimeout, clearTimeout }) {
  const context = {
    exports: {}, process: { env }, URL, AbortController, ...timers,
    require(name) {
      assert.equal(name, 'expo/fetch');
      return { fetch };
    },
  };
  runInNewContext(outputText, context, { filename });
  return context.exports;
}

function completion(content) {
  return { ok: true, json: async () => ({ choices: [{ message: { content } }] }) };
}

test('configuration requires both settings and restricts requests to the local server', async t => {
  const fetch = t.mock.fn();
  const env = {};
  const { getLocalModelConfig, requestLocalReply } = loadModel(fetch, env);
  assert.equal(getLocalModelConfig(), null);
  env.EXPO_PUBLIC_LOCAL_MODEL_URL = 'http://10.0.2.2:8085/';
  assert.equal(getLocalModelConfig(), null);
  env.EXPO_PUBLIC_LOCAL_MODEL_NAME = ' test-model ';
  assert.deepEqual({ ...getLocalModelConfig() }, { baseUrl: 'http://10.0.2.2:8085/v1', model: 'test-model' });
  for (const url of ['https://example.com/v1', 'http://127.0.0.1.example.com/v1',
    'https://abc@localhost/v1', 'http://localhost/v1?token=x', 'file:///v1']) {
    env.EXPO_PUBLIC_LOCAL_MODEL_URL = url;
    assert.equal(getLocalModelConfig(), null);
    await assert.rejects(requestLocalReply({ ...config, baseUrl: url }, turn));
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test('sends the latest four complete exchanges and returns a short Korean speech bubble', async t => {
  const fetch = t.mock.fn(async () => completion('<think>비공개 생각</think>\n## **반가워요!**\n- [어디](https://example.com) 다녀오셨어요?'));
  const { requestLocalReply } = loadModel(fetch);
  const history = Array.from({ length: 6 }, (_, i) => ({ sent: '질문' + i, reply: '대답' + i }));
  assert.equal(await requestLocalReply(config, { ...turn, history }), '반가워요! 어디 다녀오셨어요?');
  const [url, opts] = fetch.mock.calls[0].arguments;
  assert.equal(url, 'http://127.0.0.1:8085/v1/chat/completions');
  assert.equal(opts.credentials, 'omit');
  assert.equal(opts.redirect, 'error');
  assert.equal(opts.method, 'POST');
  const body = JSON.parse(opts.body);
  assert.equal(body.model, config.model);
  assert.match(body.messages[0].content, /복실이/);
  assert.equal(body.messages[0].role, 'system');
  assert.deepEqual(body.messages.slice(1), [
    ...history.slice(-4).flatMap(({ sent, reply }) => [
      { role: 'user', content: sent }, { role: 'assistant', content: reply },
    ]),
    { role: 'user', content: turn.message },
  ]);
});

test('drops reasoning-only, malformed and untranslated completions, and keeps whole sentences', async () => {
  for (const text of [null, ' ', '<think>답변을 고민하는 중', '<think>생각</think>', 'hello',
    '```js\n내부 기록\n```', '긴말'.repeat(85)]) {
    const { requestLocalReply } = loadModel(async () => completion(text));
    await assert.rejects(requestLocalReply(config, turn));
  }
  const { requestLocalReply } = loadModel(async () => completion('반가워요! ' + '추가 설명 '.repeat(40)));
  assert.equal(await requestLocalReply(config, turn), '반가워요!');
});

test('repeated input, clear casual endings and drafting notes fall back to on-device dialogue', async () => {
  const message = '오늘 장터에서 노란 국화를 샀어요.';
  for (const text of [message, '“오늘 장터에서 노란국화를 샀어요!”',
    '예쁜 꽃을 보니 기분 좋았겠어.', '꽃이 활짝 피었네!', '시장에 못 갔다.',
    '예뻤겠어요. (1) 이름: 오늘 (2) 내용: 정원에 다녀왔습니다.',
    '다음은 맞춤형 답변입니다: 잘 다녀오셨어요?']) {
    const { requestLocalReply } = loadModel(async () => completion(text));
    await assert.rejects(requestLocalReply(config, { ...turn, message }));
  }
  const dialect = loadModel(async () => completion('그러셨슈? 노란 국화가 예뻤겠네예. 또 들려주셔유.'));
  assert.equal(await dialect.requestLocalReply(config, { ...turn, message }), '그러셨슈? 노란 국화가 예뻤겠네예.');
});

test('a completed action cannot become a wish for the same event, but a wish for its outcome is fine', async () => {
  const options = { ...turn, message: '창가에 봉선화를 심었어요.' };
  const reply = text => loadModel(async () => completion(text)).requestLocalReply(config, options);
  await assert.rejects(reply('창가에 봉선화를 심었으면 좋겠습니다.'));
  for (const text of ['창가에 봉선화를 심으셨군요.', '창가에 봉선화가 예쁘게 피면 좋겠어요.']) {
    assert.equal(await reply(text), text);
  }
});

test('cancellation and timeout stop the in-flight request, and server errors reach the caller', async t => {
  const fetch = t.mock.fn((_, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')));
  }));
  let timeout;
  const timers = { setTimeout(fn) { timeout = fn; }, clearTimeout: t.mock.fn() };
  const { requestLocalReply } = loadModel(fetch, {}, timers);
  const controller = new AbortController();
  const canceled = requestLocalReply(config, { ...turn, signal: controller.signal });
  controller.abort();
  await assert.rejects(canceled);
  await assert.rejects(requestLocalReply(config, { ...turn, signal: controller.signal }));
  assert.equal(fetch.mock.callCount(), 1);
  const timedOut = requestLocalReply(config, turn);
  timeout();
  await assert.rejects(timedOut);
  assert.equal(timers.clearTimeout.mock.callCount(), 2);

  const offline = loadModel(async () => ({ ok: false }));
  await assert.rejects(offline.requestLocalReply(config, turn));
});
