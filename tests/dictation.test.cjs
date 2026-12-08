const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

const filename = require.resolve('../src/dictation.ts');
const { outputText } = ts.transpileModule(readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});

function loadDictation(platform, startActivityAsync, service, version = 36) {
  const imports = [];
  const context = {
    exports: {},
    setTimeout, clearTimeout,
    require(name) {
      imports.push(name);
      if (name === 'react-native') return { Platform: { OS: platform, Version: version } };
      if (name === 'expo-speech-recognition') {
        if (!service) throw new Error('Native module missing');
        return { ExpoSpeechRecognitionModule: service };
      }
      assert.equal(name, 'expo-intent-launcher');
      return { startActivityAsync, ResultCode: { Success: -1, Canceled: 0 }, ActivityAction: { VOICE_INPUT_SETTINGS: 'android.settings.VOICE_INPUT_SETTINGS' } };
    },
  };
  runInNewContext(outputText, context, { filename });
  return { ...context.exports, imports };
}

test('Android explains unavailable recognition inline without launching a separate recognizer window', async t => {
  const externalDialog = t.mock.fn();
  const { dictateKorean } = loadDictation('android', externalDialog);
  await assert.rejects(dictateKorean(), { code: 'android-service' });
  assert.equal(externalDialog.mock.callCount(), 0);
});

function speechService() {
  const listeners = new Map();
  const service = {
    permissions: 0, stops: 0, aborts: 0, starts: [], listeners,
    isRecognitionAvailable: () => true,
    supportsOnDeviceRecognition: () => false,
    requestPermissionsAsync: async () => { service.permissions++; return { granted: true }; },
    start(options) { service.starts.push(options); listeners.get('start')(); },
    stop() { service.stops++; },
    abort() { service.aborts++; },
    addListener(name, listener) {
      listeners.set(name, listener);
      return { remove() { listeners.delete(name); } };
    },
  };
  return service;
}

test('one press starts Korean recognition on iOS, Android and a supported browser', async () => {
  for (const platform of ['ios', 'android', 'web']) {
    const service = speechService();
    const { dictateKorean } = loadDictation(platform, undefined, service);
    let stop;
    const result = dictateKorean({ onListening: finish => { stop = finish; } });
    // The browser must start in the tap handler, before waiting for a permission promise.
    if (platform === 'web') assert.equal(service.starts.length, 1);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(service.permissions, platform === 'web' ? 0 : 1);
    assert.equal(service.starts[0].lang, 'ko-KR');
    assert.equal(service.starts[0].continuous, platform !== 'android');
    if (platform === 'android') {
      assert.equal(service.starts[0].androidIntentOptions.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 2_000);
      assert.equal(service.starts[0].androidIntentOptions.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 2_000);
    }
    service.listeners.get('result')({ results: [{ transcript: '오늘 산책' }], isFinal: false });
    stop();
    assert.equal(service.stops, 1);
    const onResult = service.listeners.get('result');
    const onEnd = service.listeners.get('end');
    onResult({ results: [{ transcript: '오늘 산책했어요.' }], isFinal: true });
    if (platform !== 'android') onEnd();
    // 뒤늦게 빈 결과나 종료 통지가 와도 확정한 말은 한 번만 보낸다.
    assert.equal(await Promise.race([result, new Promise(r => setImmediate(() => r('대기 중')))]), '오늘 산책했어요.');
    assert.equal(service.aborts, platform === 'android' ? 1 : 0);
    onResult({ results: [], isFinal: true });
    onEnd();
    assert.equal(service.starts[0].interimResults, platform !== 'android');
    assert.equal(service.listeners.size, 0);
  }
});

for (const platform of ['ios', 'web']) {
  test(platform + '는 말을 시작한 뒤 2초 쉬면 마치고, 중간에 이어 말한 구절은 한 번만 보낸다', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const service = speechService();
    const { dictateKorean } = loadDictation(platform, undefined, service);
    const words = dictateKorean();
    await new Promise(setImmediate);
    t.mock.timers.tick(2_100);
    assert.equal(service.stops, 0);
    const result = (transcript, isFinal) => service.listeners.get('result')({ results: [{ transcript }], isFinal });
    result('오늘', false);
    result('오늘', true);
    t.mock.timers.tick(1_500);
    service.listeners.get('speechstart')();
    if (platform === 'ios') service.listeners.get('volumechange')({ value: 4 });
    result('산책했어요', false);
    t.mock.timers.tick(1_999);
    assert.equal(service.stops, 0);
    t.mock.timers.tick(1);
    assert.equal(service.stops, 1);
    result('산책했어요', true);
    service.listeners.get('end')();
    assert.equal(await words, '오늘 산책했어요');
    t.mock.timers.tick(5_000);
    assert.equal(service.stops, 1);
  });
}

test('Android 13 이상에서 2초 침묵 뒤 구간별 확정 결과를 요청한다', async () => {
  for (const version of [32, 33, 37]) {
    const service = speechService();
    const { dictateKorean } = loadDictation('android', undefined, service, version);
    const heard = dictateKorean();
    await new Promise(setImmediate);
    const options = service.starts[0].androidIntentOptions;
    const silenceKey = 'android.speech.extras.SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS';
    service.listeners.get('result')({ results: [{ transcript: '바다로 산책을 가요' }], isFinal: true });
    assert.equal(await heard, '바다로 산책을 가요');
    assert.equal(options.EXTRA_SEGMENTED_SESSION, version >= 33 ? silenceKey : undefined);
    assert.equal(options.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 2_000);
  }
});

test('Android allows online Korean and retries an installed on-device Korean model at most once', async t => {
  const service = speechService();
  service.supportsOnDeviceRecognition = () => true;
  service.getSupportedLocales = async () => ({ installedLocales: ['en-US', 'ko_KR'] });
  const externalDialog = t.mock.fn();
  const { dictateKorean } = loadDictation('android', externalDialog, service);
  const result = dictateKorean();
  await new Promise(setImmediate);
  assert.equal(service.starts[0].requiresOnDeviceRecognition, undefined);
  assert.equal(service.starts[0].androidIntentOptions?.EXTRA_PREFER_OFFLINE, undefined);
  service.listeners.get('error')({ error: 'language-not-supported' });
  await new Promise(setImmediate);
  assert.equal(service.starts.length, 2);
  assert.equal(service.starts[1].requiresOnDeviceRecognition, true);
  service.listeners.get('error')({ error: 'language-not-supported' });
  await assert.rejects(result, { code: 'android-service' });
  assert.equal(externalDialog.mock.callCount(), 0);
  assert.equal(service.starts.length, 2);
});

test('missing Korean uses the platform setup paths and reports the actual pack download state', async t => {
  const service = speechService();
  service.supportsOnDeviceRecognition = () => true;
  service.getSupportedLocales = async () => ({ installedLocales: ['en-US'] });
  const launch = t.mock.fn(async () => ({}));
  const api = loadDictation('android', launch, service);
  const result = api.dictateKorean();
  await new Promise(setImmediate);
  service.listeners.get('error')({ error: 'language-not-supported' });
  await assert.rejects(result, { code: 'android-service', message: /음성 입력 설정/ });
  assert.equal(service.starts.length, 1);
  assert.equal(api.canDownloadKoreanDictationPack(), true);
  for (const [status, notice] of [['download_success', /준비됐어요/], ['download_scheduled', /예약됐어요/], ['opened_dialog', /시스템 창/]]) {
    service.androidTriggerOfflineModelDownload = async ({ locale }) => { assert.equal(locale, 'ko-KR'); return { status }; };
    assert.match(await api.downloadKoreanDictationPack(), notice);
  }
  await api.openAndroidDictationSettings();
  assert.equal(launch.mock.calls[0].arguments[0], 'android.settings.VOICE_INPUT_SETTINGS');
  assert.equal(loadDictation('android', launch, service, 31).canDownloadKoreanDictationPack(), false);
  const missing = loadDictation('android', async () => { throw new Error('No recognizer activity'); });
  assert.equal(missing.canDownloadKoreanDictationPack(), false);
  await assert.rejects(missing.dictateKorean(), { code: 'android-service' });
});

test('Android network errors try installed Korean once and otherwise offer voice setup', async () => {
  for (const installedLocales of [[], ['ko-KR']]) {
    const service = speechService();
    service.supportsOnDeviceRecognition = () => true;
    service.getSupportedLocales = async () => ({ installedLocales });
    const { dictateKorean } = loadDictation('android', undefined, service);
    const result = dictateKorean();
    const rejection = assert.rejects(result, { code: 'android-service', message: /음성 서비스에 연결하지 못했어요.*음성 입력 설정/ });
    await new Promise(setImmediate);
    service.listeners.get('error')({ error: 'network' });
    await new Promise(setImmediate);
    if (installedLocales.length) {
      assert.equal(service.starts[1].requiresOnDeviceRecognition, true);
      service.listeners.get('error')({ error: 'network' });
    }
    await rejection;
    assert.equal(service.starts.length, installedLocales.length ? 2 : 1);
  }
});

test('an installed on-device service can recognize Korean even without a system default', async () => {
  const service = speechService();
  service.isRecognitionAvailable = () => false;
  service.supportsOnDeviceRecognition = () => true;
  service.getSupportedLocales = async () => ({ installedLocales: ['ko-KR'] });
  const { dictateKorean } = loadDictation('android', undefined, service);
  const result = dictateKorean();
  await new Promise(setImmediate);
  assert.equal(service.starts[0].requiresOnDeviceRecognition, true);
  service.listeners.get('result')({ results: [{ transcript: '오늘은 비가 와요.' }], isFinal: true });
  assert.equal(await result, '오늘은 비가 와요.');
});

test('closing before or during recognition leaves no live microphone or late result', async () => {
  const service = speechService();
  const { dictateKorean } = loadDictation('ios', undefined, service);
  const before = new AbortController();
  const waiting = dictateKorean({ signal: before.signal });
  before.abort();
  assert.equal(await waiting, null);
  assert.equal(service.starts.length, 0);
  const during = new AbortController();
  const listening = dictateKorean({ signal: during.signal });
  await new Promise(resolve => setImmediate(resolve));
  during.abort();
  assert.equal(await listening, null);
  assert.equal(service.aborts, 1);
  assert.equal(service.listeners.size, 0);
});

test('permission denial and no speech leave the composer available for typed input', async () => {
  const service = speechService();
  const { dictateKorean } = loadDictation('ios', undefined, service);
  service.requestPermissionsAsync = async () => ({ granted: false });
  await assert.rejects(dictateKorean(), { code: 'unavailable', message: /권한/ });
  assert.equal(service.starts.length, 0);
  service.requestPermissionsAsync = async () => ({ granted: true });
  const listening = dictateKorean();
  await new Promise(resolve => setImmediate(resolve));
  service.listeners.get('error')({ error: 'no-speech' });
  await assert.rejects(listening, { code: 'empty' });
  assert.equal(service.listeners.size, 0);
});

test('partial words are never sent when the mic closes without a final result', async () => {
  for (const platform of ['ios', 'android', 'web']) {
    const service = speechService();
    const { dictateKorean } = loadDictation(platform, undefined, service);
    const result = dictateKorean();
    await new Promise(setImmediate);
    service.listeners.get('result')({ results: [{ transcript: '확정되지 않은 내용' }], isFinal: false });
    service.listeners.get('end')();
    await assert.rejects(result, { code: 'empty' });
    assert.equal(service.listeners.size, 0);
  }
});

test('unsupported platforms can use the app without loading an Android native module', async () => {
  for (const platform of ['ios', 'web']) {
    const { dictateKorean, imports } = loadDictation(platform);
    await assert.rejects(dictateKorean(), { code: 'unavailable' });
    assert.ok(!imports.includes('expo-intent-launcher'));
  }
});
