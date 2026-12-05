const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

const source = readFileSync(require.resolve('../src/useBubbleSpeech.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const reply = id => ({ id, friend: 'hodam', text: '반가워유.', deviceOnly: false });

function screen(initialMuted = false) {
  const hooks = [];
  const calls = [];
  const settings = { autoRead: !initialMuted, volume: 1 };
  const appState = { currentState: 'active', addEventListener: (_, callback) => {
    appState.change = callback;
    return { remove() {} };
  } };
  let cursor = 0;
  function ref(value) {
    const index = cursor++;
    return hooks[index] ??= { current: value };
  }
  function memo(deps, create) {
    const slot = ref(undefined);
    if (!slot.current || deps.some((value, index) => value !== slot.current.deps[index])) {
      slot.current = { deps, value: create() };
    }
    return slot.current.value;
  }
  const modules = {
    react: {
      useRef: ref,
      useState(initial) {
        const slot = ref(initial);
        return [slot.current, value => { slot.current = value; }];
      },
      useEffect: (effect, deps) => memo(deps, effect),
      useCallback: (callback, deps) => memo(deps, () => callback),
    },
    'react-native': { AppState: appState },
    './replyAudio': { playReply: (turn, signal, onStart, volume) => new Promise((finish, fail) => {
      calls.push({ turn, signal, onStart, volume, finish, fail });
      signal.addEventListener('abort', finish);
    }) },
  };
  const context = { exports: {}, require: name => modules[name], AbortController, setTimeout, clearTimeout };
  runInNewContext(outputText, context);
  return { calls, appState, settings, render(turn, visible = true) {
    cursor = 0;
    return context.exports.useBubbleSpeech(turn, settings, visible);
  } };
}

test('새 답변은 한 번만 낭독하고 시작 전·재생 중 모두 즉시 취소한다', async () => {
  const ui = screen();
  ui.render();
  assert.equal(ui.calls.length, 0);
  const first = reply('first');
  let controls = ui.render(first);
  await Promise.resolve();
  assert.equal(ui.calls.length, 1);
  ui.settings.autoRead = false;
  ui.render(first);
  assert.equal(ui.calls[0].signal.aborted, true);
  ui.calls[0].onStart();
  controls = ui.render(first);
  assert.equal(controls.speechStatus, 'idle');
  const second = reply('second');
  ui.render(second);
  assert.equal(ui.calls.length, 1);
  ui.settings.autoRead = true;
  ui.render(second);
  assert.equal(ui.calls.length, 1);
  const third = reply('third');
  ui.render(third);
  await Promise.resolve();
  ui.calls[1].onStart();
  controls = ui.render(third);
  assert.equal(controls.speechStatus, 'speaking');
  ui.settings.volume = 0;
  ui.render(third);
  assert.equal(ui.calls[1].signal.aborted, true);
  await Promise.resolve();
  assert.equal(ui.render(third).speechStatus, 'idle');
});

test('저장한 음소거, 기록 화면 및 백그라운드에서는 요청하지 않고 이전 답변을 재생하지 않는다', async () => {
  const ui = screen(true);
  const first = reply('one');
  ui.render(first);
  ui.settings.autoRead = true;
  const hidden = reply('history');
  ui.render(hidden, false);
  ui.render(hidden, true);
  ui.appState.currentState = 'background';
  ui.render(reply('background'));
  assert.equal(ui.calls.length, 0);
  ui.appState.currentState = 'active';
  const sameText = reply('fresh');
  ui.settings.volume = 0;
  ui.render(reply('silent'));
  ui.settings.volume = 0.35;
  ui.render(sameText);
  ui.render(sameText);
  await Promise.resolve();
  assert.equal(ui.calls.length, 1);
  assert.equal(ui.calls[0].volume, 0.35);
  ui.appState.change('inactive');
  assert.equal(ui.calls[0].signal.aborted, true);
});

test('캐릭터 음성 실패 후 선택한 답변만 기기 음성으로 읽고 중복 탭·기기 음성 실패를 구분한다', async () => {
  const ui = screen();
  const turn = reply('cloud-limit');
  ui.render(turn);
  await Promise.resolve();
  ui.calls[0].fail(new Error('캐릭터 음성 한도'));
  await new Promise(resolve => setImmediate(resolve));
  const alternative = ui.render(turn).readOnDevice;
  assert.equal(typeof alternative, 'function');
  alternative();
  alternative();
  await Promise.resolve();
  assert.equal(ui.calls.length, 2);
  assert.equal(ui.calls[1].turn.deviceOnly, true);
  assert.equal(ui.calls[1].turn.text, turn.text);
  ui.calls[1].fail(new Error('기기 음성 준비 실패'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(ui.render(turn).deviceSpeechFailed, true);
  ui.appState.currentState = 'background';
  ui.appState.change('background');
  ui.render(turn).readOnDevice();
  assert.equal(ui.calls.length, 2);
  ui.appState.currentState = 'active';
  ui.appState.change('active');
  const returned = ui.render(turn);
  assert.equal(returned.deviceSpeechFailed, true);
  assert.equal(ui.calls.length, 2);
  returned.readOnDevice();
  await Promise.resolve();
  assert.equal(ui.calls.length, 3);
  assert.deepEqual(ui.calls.map(call => call.turn.deviceOnly), [false, true, true]);
  assert.equal(ui.calls[2].turn.id, turn.id);
  ui.calls[2].finish();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(ui.render(turn).readOnDevice, undefined);
});

test('새 답변이나 음소거로 바꾸면 이전 기기 음성 실패가 남지 않는다', async () => {
  const ui = screen();
  const first = { ...reply('device'), deviceOnly: true };
  ui.render(first);
  await Promise.resolve();
  ui.calls[0].fail(new Error('음성 없음'));
  await new Promise(resolve => setImmediate(resolve));
  const retry = ui.render(first).readOnDevice;
  assert.equal(ui.render(first, false).readOnDevice, undefined);
  const second = reply('new');
  ui.render(second);
  await Promise.resolve();
  ui.calls[1].finish();
  await new Promise(resolve => setImmediate(resolve));
  retry();
  assert.equal(ui.calls.length, 2);
  ui.settings.autoRead = false;
  assert.equal(ui.render(second).deviceSpeechFailed, false);
});
