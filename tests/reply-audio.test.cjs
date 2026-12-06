const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const { setImmediate: nextTick } = require('node:timers/promises');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

function load(file, modules, globals = {}) {
  const source = readFileSync(require.resolve(file), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const exports = {};
  runInNewContext(outputText, { exports, require: key => modules[key], Error, Response, AbortSignal, ...globals });
  return exports;
}

const reply = { id: 'test', friend: 'dodam', text: '반가워유.', deviceOnly: false, guest: false, voiceTicket: 'accepted-reply' };
function playback(fetch, os = 'ios') {
  const player = { addListener: (_, fn) => { player.event = fn; }, play: test.mock.fn(), pause: test.mock.fn(), release: test.mock.fn() };
  const clear = test.mock.fn();
  const speech = { speak: test.mock.fn(), stop: test.mock.fn(async () => {}), getAvailableVoicesAsync: test.mock.fn(async () => []) };
  const { playReply } = load('../src/replyAudio.ts', {
    'expo-audio': { setAudioModeAsync: async () => {}, createAudioPlayer: () => player },
    'expo-file-system': { Paths: { cache: '/' }, File: class { uri = 'file://test.mp3'; write = async () => {}; delete = clear; } },
    'expo-speech': speech, 'react-native': { Platform: { OS: os } },
    './chat': { conversationHeaders: guest => guest ? { 'X-Malddokmu-Guest': '1' } : { Authorization: 'Bearer test' } },
    './auth/state': {},
  }, { fetch });
  return { player, clear, speech, playReply };
}

test('음성 준비 중 취소하면 늦은 응답이 와도 재생하지 않는다', async () => {
  let finish;
  const controller = new AbortController();
  const { playReply, player } = playback((_, init) => {
    assert.equal(init.signal, controller.signal);
    return new Promise(resolve => { finish = resolve; });
  });
  const reading = playReply(reply, controller.signal, assert.fail);
  controller.abort();
  finish(new Response('audio'));
  await reading;
  assert.equal(player.play.mock.callCount(), 0);
});

test('손님과 회원 모두 답변에 발급된 음성 이용 정보로 캐릭터 음성을 요청한다', async () => {
  for (const guest of [true, false]) {
    const controller = new AbortController();
    const { playReply, player } = playback(async (url, init) => {
      assert.equal(url, '/api/tts');
      assert.equal(init.headers.Authorization, guest ? undefined : 'Bearer test');
      assert.equal(init.headers['X-Malddokmu-Guest'], guest ? '1' : undefined);
      assert.deepEqual(JSON.parse(init.body), { friend: reply.friend, text: reply.text, voiceTicket: reply.voiceTicket });
      return new Response('audio');
    });
    const reading = playReply({ ...reply, guest }, controller.signal, assert.fail);
    await nextTick();
    player.event({ didJustFinish: true });
    await reading;
  }
});

test('음성 연결 또는 다운로드가 중간에 끊기면 한국어로 안내하고 플레이어를 만들지 않는다', async () => {
  for (const [fetch, message] of [
    [async () => { throw new TypeError('Network request failed'); }, /인터넷 연결/],
    [async () => ({ ok: true, status: 200, arrayBuffer: async () => { throw new TypeError('terminated'); } }), /끝까지/],
  ]) {
    const { playReply, player } = playback(fetch);
    await assert.rejects(playReply(reply, new AbortController().signal, assert.fail), message);
    assert.equal(player.play.mock.callCount(), 0);
  }
});

test('재생 중 음소거하면 즉시 플레이어를 멈추고 임시 파일과 플레이어를 정리한다', async () => {
  const controller = new AbortController();
  const { playReply, player, clear } = playback(async () => new Response('audio'));
  const started = test.mock.fn();
  const reading = playReply(reply, controller.signal, started);
  await nextTick();
  player.event({ playing: true });
  assert.equal(started.mock.callCount(), 1);
  controller.abort();
  assert.equal(player.pause.mock.callCount(), 1);
  await reading;
  assert.equal(player.release.mock.callCount(), 1);
  assert.equal(clear.mock.callCount(), 1);
});

test('기기 답변을 선택하면 음성을 서버에 보내지 않으며 기기 낭독도 중지된다', async () => {
  const controller = new AbortController();
  const { playReply, speech } = playback(assert.fail);
  const reading = playReply({ ...reply, deviceOnly: true }, controller.signal, assert.fail);
  await nextTick();
  assert.equal(speech.speak.mock.callCount(), 1);
  controller.abort();
  assert.equal(speech.stop.mock.callCount(), 1);
  await reading;
});

test('설정한 음량을 캐릭터 플레이어와 기기 낭독에 적용하고, 0에서는 음성을 요청하지 않는다', async () => {
  const controller = new AbortController();
  const fetch = test.mock.fn(async () => new Response('audio'));
  const { playReply, player, speech } = playback(fetch);
  await playReply(reply, controller.signal, assert.fail, 0);
  assert.equal(fetch.mock.callCount(), 0);
  const remote = playReply(reply, controller.signal, assert.fail, 0.3);
  await nextTick();
  assert.equal(player.volume, 0.3);
  player.event({ didJustFinish: true });
  await remote;
  const local = { ...reply, deviceOnly: true };
  await playReply(local, controller.signal, assert.fail, 0);
  assert.equal(speech.speak.mock.callCount(), 0);
  const device = playReply(local, controller.signal, assert.fail, 0.6);
  await nextTick();
  const options = speech.speak.mock.calls[0].arguments[1];
  assert.equal(options.volume, 0.6);
  options.onDone();
  await device;
});

test('Android 엔진의 음성 목록 조회 실패와 한국어 음성 미설치를 구분해 안내한다', async () => {
  const { playReply, speech } = playback(assert.fail, 'android');
  for (const [list, message] of [
    [async () => { throw new Error('TTS engine not available'); }, /음성 목록을 불러오지 못했어요/],
    [async () => [{ identifier: 'en-us-voice', language: 'en-US' }], /한국어 음성을 설치/],
  ]) {
    speech.getAvailableVoicesAsync.mock.mockImplementation(list);
    await assert.rejects(playReply({ ...reply, deviceOnly: true }, new AbortController().signal, assert.fail), message);
    assert.equal(speech.speak.mock.callCount(), 0);
  }
});

test('인증·취소·캐릭터 검사를 통과한 음성 요청만 전송하며 연결 중단을 타입캐스트에도 전달한다', async () => {
  const sheets = load('../src/server/sheets.ts', {});
  const owner = { guestHash: 'test-guest' };
  const trial = { trialOwner: async () => owner, authorizeVoice: test.mock.fn(async () => {}) };
  const fetch = test.mock.fn(async () => new Response('audio'));
  const { POST } = load('../src/app/api/tts+api.ts', {
    '../../server/trial': trial, '../../server/sheets': sheets,
  }, { fetch, process: { env: { TYPECAST_API_KEY: 'test' } } });
  const request = (friend, signal) => new Request('http://localhost/api/tts', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ friend, text: '반가워유.', voiceTicket: 'accepted-reply' }), signal });
  assert.equal((await POST(request('__proto__'))).status, 400);
  await POST(request('hodam', AbortSignal.abort()));
  assert.equal(fetch.mock.callCount(), 0);
  const controller = new AbortController();
  const response = await POST(request('hodam', controller.signal));
  assert.equal(response.headers.get('content-type'), 'audio/mpeg');
  assert.equal(trial.authorizeVoice.mock.callCount(), 1);
  assert.deepEqual([...trial.authorizeVoice.mock.calls[0].arguments], [owner, 'hodam', '반가워유.', 'accepted-reply']);
  const [, options] = fetch.mock.calls[0].arguments;
  assert.equal(JSON.parse(options.body).voice_id, 'tc_68662745779b66ba84fc4d84');
  controller.abort();
  assert.equal(options.signal.aborted, true);
  trial.authorizeVoice.mock.mockImplementation(async () => { throw new sheets.ApiError(409, '이미 읽은 답변'); });
  assert.equal((await POST(request('hodam'))).status, 409);
  trial.trialOwner = async () => { throw new sheets.ApiError(401, '로그인 필요'); };
  assert.equal((await POST(request('hodam'))).status, 401);
  assert.equal(fetch.mock.callCount(), 1);
});
