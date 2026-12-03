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
    './replyAudio': { playReply: (turn, signal, onStart) => new Promise((finish, fail) => {
      calls.push({ turn, signal, onStart, finish, fail });
      signal.addEventListener('abort', finish);
    }) },
  };
  const context = { exports: {}, require: name => modules[name], AbortController, setTimeout, clearTimeout };
  runInNewContext(outputText, context);
  return { calls, appState, render(turn, visible = true) {
    cursor = 0;
    return context.exports.useBubbleSpeech(turn, initialMuted, visible);
  } };
}

test('새 답변은 한 번만 낭독하고 시작 전·재생 중 모두 즉시 취소한다', async () => {
  const ui = screen();
  ui.render();
  assert.equal(ui.calls.length, 0);
  const first = reply('first');
  let controls = ui.render(first);
  assert.equal(ui.calls.length, 1);
  assert.equal(controls.toggleMute(), true);
  assert.equal(ui.calls[0].signal.aborted, true);
  ui.calls[0].onStart();
  controls = ui.render(first);
  assert.equal(controls.speechStatus, 'idle');
  const second = reply('second');
  ui.render(second);
  assert.equal(ui.calls.length, 1);
  assert.equal(controls.toggleMute(), false);
  ui.render(second);
  assert.equal(ui.calls.length, 1);
  const third = reply('third');
  ui.render(third);
  ui.calls[1].onStart();
  controls = ui.render(third);
  assert.equal(controls.speechStatus, 'speaking');
  controls.toggleMute();
  assert.equal(ui.calls[1].signal.aborted, true);
  await Promise.resolve();
  assert.equal(ui.render(third).speechStatus, 'idle');
});

test('저장한 음소거, 기록 화면 및 백그라운드에서는 요청하지 않고 이전 답변을 재생하지 않는다', () => {
  const ui = screen(true);
  const first = reply('one');
  const controls = ui.render(first);
  assert.equal(controls.muted, true);
  controls.toggleMute();
  const hidden = reply('history');
  ui.render(hidden, false);
  ui.render(hidden, true);
  ui.appState.currentState = 'background';
  ui.render(reply('background'));
  assert.equal(ui.calls.length, 0);
  ui.appState.currentState = 'active';
  const sameText = reply('fresh');
  ui.render(sameText);
  ui.render(sameText);
  assert.equal(ui.calls.length, 1);
  ui.appState.change('inactive');
  assert.equal(ui.calls[0].signal.aborted, true);
});
