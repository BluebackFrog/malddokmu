const assert = require('node:assert/strict');
const { afterEach, beforeEach, test } = require('node:test');
const fs = require('node:fs');
const ts = require('typescript');

require.extensions['.ts'] = (module, file) => {
  const compiled = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const load = module.require.bind(module);
  module.require = name => name === 'expo/fetch' ? { fetch: (...args) => global.fetch(...args) } : load(name);
  module._compile(compiled.outputText, file);
};
require.extensions['.webp'] = module => { module.exports = 1; };
const { conversationReply } = require('../src/conversationReplies.ts');
const { greetingTurn, startTopic } = require('../src/conversation.ts');

const { setSession } = require('../src/auth/state.ts');
beforeEach(() => setSession({ user: { id: 'test-member' }, token: 'a'.repeat(64), expiresAt: Date.now() + 60000 }));
const originalFetch = global.fetch;
const env = ['EXPO_PUBLIC_CHAT_MODE', 'EXPO_PUBLIC_LOCAL_MODEL_URL', 'EXPO_PUBLIC_LOCAL_MODEL_NAME'];
const original = env.map(key => process.env[key]);
afterEach(() => {
  global.fetch = originalFetch;
  env.forEach((key, i) => {
    if (original[i] === undefined) delete process.env[key];
    else process.env[key] = original[i];
  });
});

function options(topic, message) {
  env.forEach(key => { delete process.env[key]; });
  return { friend: 'boksoon', turn: startTopic('boksoon', topic), opener: startTopic('boksoon', topic).text, message, recent: [],
    archive: [], deviceOnly: false, signal: new AbortController().signal };
}

test('a new greeting can coexist with saved conversations without resuming old cloud context', async () => {
  const input = options('말동무', '오늘 날씨가 참 좋네요.');
  input.turn = greetingTurn(input.friend);
  input.opener = input.turn.text;
  input.archive = [{ sent: '어제 이야기', reply: '지난번 답변' }];
  let body;
  global.fetch = async (url, init) => {
    assert.equal(url, '/api/chat');
    body = JSON.parse(init.body);
    return Response.json({ reply: '산책하기 좋은 날이네요.' });
  };
  assert.equal(input.turn.pose, 'greet');
  const next = await conversationReply(input);
  assert.deepEqual(body.messages, [
    { role: 'assistant', content: input.turn.text }, { role: 'user', content: input.message },
  ]);
  assert.equal(next.text, '산책하기 좋은 날이네요.');
});

test('cloud health replies retain their sources and use recent messages from the active session', async () => {
  const input = options('건강정보', '물을 마셔야 하나요?');
  const source = { title: '질병관리청', url: 'https://health.kdca.go.kr/example' };
  input.recent = [{ sent: '걷고 왔어요.', reply: '잘 다녀오셨어요?' }];
  global.fetch = async (url, init) => {
    assert.equal(url, '/api/chat');
    const { messages, topic } = JSON.parse(init.body);
    assert.equal(topic, '건강정보');
    assert.deepEqual(messages.map(m => m.role), ['assistant', 'user', 'assistant', 'user']);
    return Response.json({ reply: '물을 챙겨 드세요.', sources: [source] });
  };
  assert.deepEqual((await conversationReply(input)).sources, [source]);
});

test('word play and explicitly chosen device answers run without a model call', async () => {
  global.fetch = () => assert.fail('Unexpected network call');
  const next = await conversationReply(options('끝말잇기', '과자'));
  assert.equal(next.word, '자두');
  const input = options('건강정보', '손은 어떻게 씻으면 좋을까요?');
  const health = await conversationReply({ ...input, deviceOnly: true });
  assert.equal(health.healthSource, 'hands');
  assert.ok(health.sources?.[0].url.startsWith('https://www.cdc.gov/'));
});

test('explicit local model uses the loopback endpoint and cloud failures stay retryable', async () => {
  const input = options('말동무', '오늘 시장에 다녀왔어요.');
  global.fetch = async () => Response.json({ error: '다시 보내 주세요.' }, { status: 503 });
  await assert.rejects(conversationReply(input), /다시 보내 주세요/);
  process.env.EXPO_PUBLIC_LOCAL_MODEL_URL = 'http://127.0.0.1:8085/v1';
  process.env.EXPO_PUBLIC_LOCAL_MODEL_NAME = 'malddokmu-local';
  global.fetch = async url => {
    assert.equal(url, 'http://127.0.0.1:8085/v1/chat/completions');
    return Response.json({ choices: [{ message: { content: '시장에서 무엇을 사셨어요?' } }] });
  };
  assert.equal((await conversationReply(input)).text, '시장에서 무엇을 사셨어요?');
});

test('a rejected local reply displays the device answer and explains the change', async () => {
  const input = options('말동무', '오늘 시장에서 딸기를 샀어요.');
  process.env.EXPO_PUBLIC_LOCAL_MODEL_URL = 'http://127.0.0.1:8085/v1';
  process.env.EXPO_PUBLIC_LOCAL_MODEL_NAME = 'malddokmu-local';
  global.fetch = async () => Response.json({ choices: [{ message: { content: input.message } }] });
  const next = await conversationReply(input);
  assert.match(next.replyNotice, /기기 답변/);
  assert.notEqual(next.text, input.message);
  const canceled = new AbortController();
  canceled.abort();
  await assert.rejects(conversationReply({ ...input, signal: canceled.signal }));
});
