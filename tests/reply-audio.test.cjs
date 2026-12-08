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
  runInNewContext(outputText, { exports, require: key => modules[key], Error, Response, AbortSignal, TransformStream, setTimeout, clearTimeout, ...globals });
  return exports;
}

const reply = { id: 'test', friend: 'dodam', text: '반가워유.', deviceOnly: false, guest: false, voiceTicket: 'accepted-reply' };
function wave(samples, length = 0xffffffff) {
  const bytes = Buffer.alloc(44 + samples.length * 2);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(0xffffffff, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(32000, 24);
  bytes.writeUInt32LE(64000, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(length, 40);
  samples.forEach((sample, i) => bytes.writeInt16LE(sample, 44 + i * 2));
  return bytes;
}

function playback(fetch, os = 'ios', webGlobals = {}) {
  const buffers = [];
  const queue = {
    connect() {}, start: test.mock.fn(), stop: test.mock.fn(),
    enqueueBuffer(buffer) { buffers.push([...buffer.samples]); return String(buffers.length); },
    render(id = buffers.length) { queue.onbufferended({ bufferId: String(id) }); },
  };
  const close = test.mock.fn(async () => {});
  class AudioContext {
    baseLatency = 0;
    outputLatency = 0;
    close = close;
    async resume() {}
    createBufferQueueSource() { return queue; }
    async decodeAudioData(bytes) {
      assert.deepEqual([...new Uint8Array(bytes)], [1, 2, 3]);
      const buffer = this.createBuffer(1, 1, 32000);
      buffer.samples[0] = 0.5;
      return buffer;
    }
    createBuffer(channels, frames, rate) {
      assert.equal(channels, 1);
      assert.equal(rate, 32000);
      return { numberOfChannels: channels, samples: new Float32Array(frames), getChannelData() { return this.samples; } };
    }
  }
  const stream = os === 'web'
    ? load('../src/replyStream.ts', { './webReplyAudio': load('../src/webReplyAudio.ts', {}, webGlobals) })
    : load('../src/replyStream.native.ts', { 'react-native-audio-api': { AudioContext } });
  const speech = { speak: test.mock.fn(), stop: test.mock.fn(async () => {}), getAvailableVoicesAsync: test.mock.fn(async () => []) };
  const { playReply } = load('../src/replyAudio.ts', {
    'expo-speech': speech, 'react-native': { Platform: { OS: os } },
    './chat': { conversationHeaders: guest => guest ? { 'X-Malddokmu-Guest': '1' } : { Authorization: 'Bearer test' } },
    './auth/state': {}, './replyStream': stream,
  }, { fetch });
  return { queue, buffers, close, speech, playReply };
}

function browserPlayback(fetch, { streaming = true, rejectPlay = false, managedOnly = false } = {}) {
  const resources = [];
  const revoke = test.mock.fn();
  const chunks = [];
  let audio;
  let resource;
  class BrowserAudio extends EventTarget {
    pause = test.mock.fn();
    load = test.mock.fn();
    removeAttribute = test.mock.fn();
    constructor() { super(); audio = this; }
    async play() {
      if (rejectPlay) throw new Error('NotAllowedError');
      if (resource instanceof Blob) this.dispatchEvent(new Event('playing'));
      else resource.dispatchEvent(new Event('sourceopen'));
    }
  }
  class MediaSource extends EventTarget {
    static isTypeSupported(type) { return streaming && type === 'audio/mpeg'; }
    addSourceBuffer() {
      const buffer = { appendBuffer(chunk) {
        chunks.push(...chunk);
        audio.dispatchEvent(new Event('playing'));
        queueMicrotask(() => buffer.onupdateend());
      } };
      return buffer;
    }
    endOfStream() { audio.onended(); }
  }
  const { playReply } = playback(fetch, 'web', {
    Audio: BrowserAudio,
    MediaSource: managedOnly ? class {} : MediaSource,
    ManagedMediaSource: managedOnly ? MediaSource : undefined,
    URL: {
      createObjectURL(value) { resources.push(value); resource = value; return 'blob:reply'; },
      revokeObjectURL: revoke,
    },
    AbortController,
  });
  return { playReply, chunks, resources, revoke, getAudio: () => audio };
}

test('웹에서 MP3 첫 조각을 재생하고 마지막 조각이 올 때까지 같은 인증 요청을 이어 간다', async () => {
  let body;
  const fetch = test.mock.fn(async (_, init) => {
    assert.equal(init.headers.Authorization, 'Bearer test');
    return new Response(new ReadableStream({ start(controller) { body = controller; } }));
  });
  const web = browserPlayback(fetch);
  const onStart = test.mock.fn();
  const reading = web.playReply(reply, new AbortController().signal, onStart, 0.4);
  await nextTick();
  body.enqueue(Uint8Array.of(1, 2));
  await nextTick();
  assert.equal(onStart.mock.callCount(), 1);
  assert.equal(web.getAudio().volume, 0.4);
  assert.deepEqual(web.chunks, [1, 2]);
  assert.equal(web.revoke.mock.callCount(), 0);
  body.enqueue(Uint8Array.of(3, 4));
  body.close();
  await reading;
  assert.deepEqual(web.chunks, [1, 2, 3, 4]);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(web.revoke.mock.callCount(), 1);
});

test('일반 MP3 지원 조회가 없는 Safari도 원격 재생을 끄고 지원되는 ManagedMediaSource로 재생한다', async () => {
  const web = browserPlayback(async () => new Response(Uint8Array.of(1, 2)), { managedOnly: true });
  const started = test.mock.fn();
  await web.playReply(reply, new AbortController().signal, started);
  assert.equal(web.getAudio().disableRemotePlayback, true);
  assert.deepEqual(web.chunks, [1, 2]);
  assert.equal(started.mock.callCount(), 1);
});

test('스트리밍 중 음소거 또는 브라우저 재생 거부 시 남은 다운로드와 플레이어를 정리한다', async () => {
  for (const rejectPlay of [false, true]) {
    const cancel = test.mock.fn();
    const fetch = test.mock.fn(async () => new Response(new ReadableStream({ cancel })));
    const web = browserPlayback(fetch, { rejectPlay });
    const controller = new AbortController();
    const reading = web.playReply(reply, controller.signal, assert.fail);
    if (rejectPlay) {
      await assert.rejects(reading, /재생하지 못했어요/);
    } else {
      await nextTick();
      controller.abort();
      assert.ok(web.getAudio().pause.mock.callCount() > 0);
      await reading;
    }
    assert.equal(cancel.mock.callCount(), 1);
    assert.equal(web.revoke.mock.callCount(), 1);
    assert.equal(fetch.mock.callCount(), 1);
  }
});

test('MP3 스트리밍 미지원 브라우저는 같은 응답을 끝까지 받은 뒤 한 번 재생한다', async () => {
  let body;
  const fetch = test.mock.fn(async () => new Response(new ReadableStream({ start(controller) { body = controller; } })));
  const web = browserPlayback(fetch, { streaming: false });
  const onStart = test.mock.fn();
  const reading = web.playReply(reply, new AbortController().signal, onStart);
  await nextTick();
  body.enqueue(Uint8Array.of(5, 6));
  await nextTick();
  assert.equal(onStart.mock.callCount(), 0);
  body.close();
  await nextTick();
  assert.equal(onStart.mock.callCount(), 1);
  const [blob] = web.resources;
  assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())], [5, 6]);
  web.getAudio().onended();
  await reading;
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(web.revoke.mock.callCount(), 1);
});

test('음성 준비 중 취소하면 늦은 응답이 와도 재생하지 않는다', async () => {
  let finish;
  const controller = new AbortController();
  const { playReply, queue } = playback((_, init) => {
    assert.equal(init.signal, controller.signal);
    return new Promise(resolve => { finish = resolve; });
  });
  const reading = playReply(reply, controller.signal, assert.fail);
  controller.abort();
  finish(new Response(wave([1000])));
  await reading;
  assert.equal(queue.start.mock.callCount(), 0);
});

test('iOS와 Android는 인증 POST 한 번으로 WAV를 받아, 마지막 조각 전에 첫 샘플부터 재생한다', async () => {
  for (const [os, guest] of [['android', true], ['ios', false]]) {
    let body;
    const fetch = test.mock.fn(async (url, init) => {
      assert.equal(url, '/api/tts');
      assert.equal(init.method, 'POST');
      assert.equal(init.headers.Accept, 'audio/wav');
      assert.equal(init.headers.Authorization, guest ? undefined : 'Bearer test');
      assert.equal(init.headers['X-Malddokmu-Guest'], guest ? '1' : undefined);
      assert.deepEqual(JSON.parse(init.body), { friend: reply.friend, text: reply.text, voiceTicket: reply.voiceTicket });
      return new Response(new ReadableStream({ start(controller) { body = controller; } }));
    });
    const { playReply, queue, buffers, close } = playback(fetch, os);
    const started = test.mock.fn();
    const reading = playReply({ ...reply, guest }, new AbortController().signal, started, 0.5);
    await nextTick();
    const bytes = wave([16384, -8192, -32768]);
    for (const piece of [bytes.subarray(0, 7), bytes.subarray(7, 31), bytes.subarray(31, 47)]) body.enqueue(piece);
    await nextTick();
    assert.equal(queue.start.mock.callCount(), 1);
    assert.equal(started.mock.callCount(), 0);
    queue.render();
    assert.equal(started.mock.callCount(), 1);
    assert.deepEqual(buffers, [[0.25]]);
    assert.equal(close.mock.callCount(), 0);
    body.enqueue(bytes.subarray(47));
    body.close();
    await nextTick();
    assert.deepEqual(buffers, [[0.25], [-0.125, -0.5]]);
    assert.equal(close.mock.callCount(), 0);
    queue.render();
    await reading;
    assert.equal(started.mock.callCount(), 1);
    assert.equal(close.mock.callCount(), 1);
    assert.equal(fetch.mock.callCount(), 1);
  }
});

test('이전 서버의 MP3 응답도 같은 인증 요청으로 재생한다', async () => {
  const fetch = test.mock.fn(async () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'audio/mpeg' } }));
  const { playReply, queue, buffers } = playback(fetch, 'android');
  const reading = playReply(reply, new AbortController().signal, () => {}, 0.5);
  await nextTick();
  assert.deepEqual(buffers, [[0.25]]);
  queue.render();
  await reading;
  assert.equal(fetch.mock.callCount(), 1);
});

test('음성 연결 실패, 잘못된 형식, 끊어진 PCM을 한국어로 안내한다', async () => {
  for (const [fetch, message] of [
    [async () => { throw new TypeError('Network request failed'); }, /인터넷 연결/],
    [async () => new Response(new ReadableStream({ start(controller) { controller.error(new Error('terminated')); } })), /끝까지/],
    [async () => new Response(Buffer.alloc(44)), /형식/],
    [async () => new Response(wave([])), /음성을 받지/],
    [async () => new Response(wave([1024], 6)), /끝까지/],
    [async () => new Response(wave([1024]).subarray(0, 45)), /끝까지/],
  ]) {
    const { playReply } = playback(fetch);
    await assert.rejects(playReply(reply, new AbortController().signal, assert.fail), message);
  }
});

test('네이티브 스트리밍 중 음소거하면 남은 다운로드와 이미 예약한 오디오를 즉시 중지한다', async () => {
  const controller = new AbortController();
  const cancel = test.mock.fn();
  const response = new Response(new ReadableStream({ start(body) { body.enqueue(wave([1234])); }, cancel }));
  const { playReply, queue, close } = playback(async () => response);
  const started = test.mock.fn();
  const reading = playReply(reply, controller.signal, started);
  await nextTick();
  queue.onpositionchanged();
  controller.abort();
  assert.equal(queue.stop.mock.callCount(), 1);
  assert.equal(cancel.mock.callCount(), 1);
  await reading;
  assert.equal(close.mock.callCount(), 1);
  assert.equal(started.mock.callCount(), 1);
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

test('음량 0에서는 음성을 요청하지 않고 기기 낭독에는 설정한 음량을 적용한다', async () => {
  const controller = new AbortController();
  const fetch = test.mock.fn();
  const { playReply, speech } = playback(fetch);
  await playReply(reply, controller.signal, assert.fail, 0);
  assert.equal(fetch.mock.callCount(), 0);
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

test('유료 WAV의 첫 조각을 즉시 전달하고 비어 있지 않은 정상 종료에서만 한 번 정산한다', async () => {
  for (const outcome of ['complete', 'provider-error', 'cancel', 'empty']) {
    let upstream;
    const record = test.mock.fn(async () => {});
    const trial = {
      trialOwner: async () => ({}),
      authorizeVoice: async () => ({ record, fetch: (_, send) => send() }),
    };
    const fetch = test.mock.fn(async (_, init) => {
      assert.equal(JSON.parse(init.body).output.audio_format, 'wav');
      return new Response(new ReadableStream({ start(controller) { upstream = controller; } }));
    });
    const { POST } = load('../src/app/api/tts+api.ts', {
      '../../server/trial': trial, '../../server/sheets': load('../src/server/sheets.ts', {}),
    }, { fetch, process: { env: { TYPECAST_API_KEY: 'test' } } });
    const response = await POST(new Request('http://localhost/api/tts', {
      method: 'POST', headers: { Accept: 'audio/wav', 'Content-Type': 'application/json' },
      body: JSON.stringify({ friend: reply.friend, text: reply.text, voiceTicket: reply.voiceTicket }),
    }));
    assert.equal(response.headers.get('Content-Type'), 'audio/wav');
    const reader = response.body.getReader();
    if (outcome !== 'empty') {
      upstream.enqueue(Uint8Array.of(1, 2));
      assert.deepEqual([...(await reader.read()).value], [1, 2]);
    }
    assert.equal(record.mock.callCount(), 0);
    if (outcome === 'complete') {
      upstream.close();
      assert.equal((await reader.read()).done, true);
    } else if (outcome === 'cancel') {
      await reader.cancel();
    } else {
      if (outcome === 'empty') upstream.close();
      else upstream.error(new Error('terminated'));
      await assert.rejects(reader.read());
    }
    assert.equal(record.mock.callCount(), outcome === 'complete' ? 1 : 0);
    assert.equal(fetch.mock.callCount(), 1);
  }
});
