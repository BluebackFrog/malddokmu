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
const { prepareGuest } = require('../src/chat.ts');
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
    archive: [], deviceOnly: false, turnId: '6bce0bb6-4552-45e1-a0e4-ba49448ab55b', guest: false, signal: new AbortController().signal };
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
    return Response.json({ reply: '산책하기 좋은 날이네요.', voiceTicket: 'voice', exhausted: false });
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
    return Response.json({ reply: '물을 챙겨 드세요.', sources: [source], voiceTicket: 'voice', exhausted: false });
  };
  assert.deepEqual((await conversationReply(input)).sources, [source]);
});

test('online word play registers the locally generated reply and returns its final voice ticket', async () => {
  const input = options('끝말잇기', '과자');
  const receipt = { voiceTicket: 'word-voice', exhausted: true };
  let body;
  global.fetch = async (url, init) => {
    assert.equal(url, '/api/trial/local');
    assert.equal(init.headers['X-Malddokmu-Turn'], input.turnId);
    assert.ok(init.headers.Authorization);
    body = JSON.parse(init.body);
    return Response.json(receipt);
  };
  const next = await conversationReply(input);
  assert.equal(next.word, '자두');
  assert.deepEqual(body, { friend: input.friend, text: next.text });
  assert.deepEqual(next.trial, receipt);
});

test('a device answer chosen after an online failure still needs a trial turn', async () => {
  const input = { ...options('건강정보', '손을 어떻게 씻으면 좋을까요?'), deviceOnly: true };
  global.fetch = async (url, init) => {
    assert.equal(url, '/api/trial/local');
    assert.equal(init.headers['X-Malddokmu-Turn'], input.turnId);
    return Response.json({ error: '이용권이 필요해요.', code: 'payment_required' }, { status: 429 });
  };
  await assert.rejects(conversationReply(input), error => error.code === 'payment_required');
});

test('the developer device mode can answer without a network request', async () => {
  const input = options('건강정보', '손은 어떻게 씻으면 좋을까요?');
  process.env.EXPO_PUBLIC_CHAT_MODE = 'device';
  global.fetch = () => assert.fail('Unexpected network call');
  const health = await conversationReply(input);
  assert.equal(health.healthSource, 'hands');
  assert.ok(health.sources?.[0].url.startsWith('https://www.cdc.gov/'));
  assert.equal(health.trial, undefined);
});

test('guest chat and word play share the guest cookie setup and enforce exhaustion for both', async () => {
  setSession(null);
  const chat = { ...options('말동무', '반가워요.'), guest: true };
  const word = { ...options('끝말잇기', '과자'), guest: true };
  let bootstrapAttempts = 0;
  global.fetch = async (url, init) => {
    assert.equal(init.headers.Authorization, undefined);
    assert.equal(init.headers['X-Malddokmu-Guest'], '1');
    if (url === '/api/trial/guest') {
      bootstrapAttempts++;
      return new Response(null, { status: bootstrapAttempts === 1 ? 503 : 204 });
    }
    assert.equal(init.headers['X-Malddokmu-Turn'], chat.turnId);
    if (url === '/api/chat') return Response.json({ reply: '어서 와요.', voiceTicket: 'last', exhausted: true });
    assert.equal(url, '/api/trial/local');
    return Response.json({ error: '로그인해 주세요.', code: 'login_required' }, { status: 429 });
  };
  await assert.rejects(conversationReply(chat), /손님 대화/);
  const next = await conversationReply(chat);
  assert.equal(next.text, '어서 와요.');
  assert.deepEqual(next.trial, { voiceTicket: 'last', exhausted: true });
  await assert.rejects(conversationReply(word), error => error.code === 'login_required');
  assert.equal(bootstrapAttempts, 2);
});

test('a live member session directs the guest room to the member route before or during a turn', async () => {
  const input = { ...options('말동무', '안녕하세요.'), guest: true };
  let signedIn = true;
  global.fetch = async url => {
    if (url === '/api/trial/guest' && !signedIn) return new Response(null, { status: 204 });
    return Response.json({ error: '회원 대화방으로 이동해 주세요.', code: 'member_session' }, { status: 409 });
  };
  await assert.rejects(prepareGuest(true), error => error.code === 'member_session');
  signedIn = false;
  await prepareGuest(true);
  signedIn = true;
  await assert.rejects(conversationReply(input), error => error.code === 'member_session');
});

test('native guest chat prepares its device identity and never uses browser signup or member credentials', async t => {
  const device = require('../src/auth/guestDevice.ts');
  const wasNative = device.usesDeviceGuest;
  device.usesDeviceGuest = true;
  t.after(() => { device.usesDeviceGuest = wasNative; });
  const prepare = t.mock.method(device, 'prepareDeviceGuest', async () => {});
  const clear = t.mock.method(device, 'clearCachedDeviceGuest', () => {});
  t.mock.method(device, 'deviceGuestHeaders', () => ({ 'X-Malddokmu-Guest': 'native', 'X-Malddokmu-Guest-Token': 'test-device' }));
  const input = { ...options('말동무', '안녕하세요.'), guest: true };
  global.fetch = async (url, init) => {
    assert.equal(url, '/api/chat');
    assert.equal(prepare.mock.callCount(), 1);
    assert.equal(init.headers.Authorization, undefined);
    assert.equal(init.headers['X-Malddokmu-Guest-Token'], 'test-device');
    assert.equal(init.headers['X-Malddokmu-Guest'], 'native');
    return Response.json({ error: '손님 연결을 다시 확인해 주세요.' }, { status: 401 });
  };
  await assert.rejects(conversationReply(input), /손님 연결/);
  assert.equal(clear.mock.callCount(), 1);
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
