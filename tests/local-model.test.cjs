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

test('a lightly paraphrased past statement cannot pass as the companion’s own experience', async () => {
  const send = (message, text) => loadModel(async () => completion(text)).requestLocalReply(config, { ...turn, message });
  await assert.rejects(send('오랜만에 동생이랑 통화했어요.', '오랜만에 동생들과 소통했어요.'));
  await assert.rejects(send('목소리를 들으니 마음이 놓였어요.', '목소리 들으니 마음이 놓였어요.'));
  for (const text of ['통화하셨군요. 어떤 얘기를 나누셨어요?', '오랜만에 동생 목소리를 들어서 반가우셨겠어요.',
    '오랜만에 동생들과 통화했어요?']) {
    assert.equal(await send('오랜만에 동생이랑 통화했어요.', text), text);
  }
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

test('Android startup exposes the PC model on device loopback and honors explicit endpoints', () => {
  const { EventEmitter } = require('node:events');
  const path = require('node:path');
  const launcher = require.resolve('../mobile/start-android-model.cjs');
  function launch(env, platform = 'darwin') {
    const children = [];
    function start(command, args, options) {
      children.push({ command, args: Array.from(args), options });
      return new EventEmitter();
    }
    const dependencies = {
      'node:path': path, 'node:fs': { existsSync: () => true }, 'node:os': { homedir: () => '/home/test' },
      'node:child_process': { spawn: start, spawnSync: start },
    };
    const load = name => dependencies[name];
    load.resolve = () => 'expo-cli';
    runInNewContext(readFileSync(launcher, 'utf8'), { require: load, URL, console,
      process: { env, argv: [], execPath: 'node', platform } });
    return children;
  }
  const [expo, adb] = launch({ ANDROID_HOME: '/sdk' });
  assert.equal(expo.options.env.EXPO_PUBLIC_LOCAL_MODEL_URL, 'http://127.0.0.1:8085/v1');
  assert.equal(adb.command, path.join('/sdk', 'platform-tools', 'adb'));
  assert.deepEqual(adb.args, ['-e', 'wait-for-device', 'reverse', 'tcp:8085', 'tcp:8085']);
  const custom = launch({ ANDROID_SERIAL: 'emulator-9999', EXPO_PUBLIC_LOCAL_MODEL_URL: 'http://localhost:9090/v1' });
  assert.deepEqual(custom[1].args, ['-s', 'emulator-9999', 'wait-for-device', 'reverse', 'tcp:9090', 'tcp:9090']);
  assert.equal(launch({ EXPO_PUBLIC_LOCAL_MODEL_URL: 'http://10.0.2.2:9090/v1' }).length, 1);
  assert.equal(launch({})[1].command, path.join('/home/test', 'Library', 'Android', 'sdk', 'platform-tools', 'adb'));
  assert.equal(launch({ LOCALAPPDATA: '/local' }, 'win32')[1].command,
    path.join('/local', 'Android', 'Sdk', 'platform-tools', 'adb.exe'));
});

test('rejects an echoed user message after a short affirmation and a recycled question on a new topic', async () => {
  const message = '새로 만든 컵에 따뜻한 차를 따랐어요.';
  const previous = { sent: '올해는 산에 다녀왔어요.', reply: '산에는 누구와 가셨나요?' };
  const reply = (text, sent = message) => loadModel(async () => completion(text)).requestLocalReply(config, {
    ...turn, message: sent, history: [previous],
  });
  await assert.rejects(reply('네, 새로 만든 컵에 따뜻한 차를 따랐어요!'));
  await assert.rejects(reply('네, 그러네요.', '네, 그러네요.'));
  await assert.rejects(reply(previous.reply));
  assert.equal(await reply('어떤 차를 드셨나요?'), '어떤 차를 드셨나요?');
  assert.equal(await reply(previous.reply, '질문을 다시 말해 주세요.'), previous.reply);
});

test('a personal anecdote does not invite the model to promise a story of its own', async () => {
  const reply = (text, message) => loadModel(async () => completion(text)).requestLocalReply(config, { ...turn, message });
  await assert.rejects(reply('조금 더 들려줄게요.', '고운 목도리를 만들었어요.'));
  await assert.rejects(reply('조금 더 들려주세요.', '고운 목도리를 만들었어요.'));
  await assert.rejects(reply('조금 더 들려 주실래 유.', '오늘 집 앞 화단에 제비꽃이 피었어요.'));
  await assert.rejects(reply('네, 오래된 사진첩에서 졸업 사진을 찾았습니다.', '오래된 사진첩에서 졸업 사진을 찾았어요.'));
  assert.equal(await reply('졸업 사진을 찾으셨군요.', '졸업 사진을 찾았어요.'), '졸업 사진을 찾으셨군요.');
  assert.equal(await reply('목도리가 따뜻하겠네요!', '고운 목도리를 만들었어요.'), '목도리가 따뜻하겠네요!');
  assert.equal(await reply('조금 더 들려줄게요.', '이야기를 조금 더 들려주세요.'), '조금 더 들려줄게요.');
});

test('answers a standalone preference without importing the user’s previous outing', async t => {
  const sent = '오늘은 동네 도서관에 다녀왔어요.';
  const history = [{ sent, reply: '어떤 책을 보셨어요?' }];
  const fetch = t.mock.fn(async () => completion('저는 여름이 좋아요.'));
  const { requestLocalReply } = loadModel(fetch);
  const ask = message => requestLocalReply(config, { ...turn, message, history });
  await ask('요즘 어떤 계절을 좋아하세요?');
  assert.deepEqual(JSON.parse(fetch.mock.calls[0].arguments[1].body).messages.map(item => item.role), ['system', 'user']);
  await ask('그중 어떤 계절을 좋아하세요?');
  assert.equal(JSON.parse(fetch.mock.calls[1].arguments[1].body).messages[1].content, sent);
  const copied = loadModel(async () => completion(sent + ' 이는 뜨거운 날씨가 되었죠.'));
  await assert.rejects(copied.requestLocalReply(config, { ...turn, message: '주말에 뭐 하세요?', history }));
  const quoted = loadModel(async () => completion('“오늘은 동네 도서관에 다녀왔어요.”라고 하셨어요.'));
  assert.match(await quoted.requestLocalReply(config, { ...turn, message: '했던 말을 그대로 들려주세요.', history }), /도서관/);
});
