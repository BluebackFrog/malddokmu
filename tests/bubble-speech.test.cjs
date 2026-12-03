const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

const source = readFileSync(require.resolve('../src/useBubbleSpeech.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } });

function simulateReading() {
  const statuses = [];
  const requests = [];
  const alerts = [];
  const timers = new Map();
  let nextTimer = 0;
  const stop = test.mock.fn(async () => {});
  const modules = {
    react: {
      useRef: current => ({ current }),
      useState: initial => [initial, value => statuses.push(value)],
      useCallback: callback => callback,
      useEffect: callback => callback(),
    },
    'react-native': {
      Platform: { OS: 'ios' },
      Alert: { alert: title => alerts.push(title) },
      AppState: { addEventListener: () => ({ remove() {} }) },
    },
    'expo-speech': { speak: (text, options) => requests.push(options), stop },
  };
  const context = {
    exports: {},
    require: name => modules[name],
    setTimeout(callback) {
      const id = ++nextTimer;
      timers.set(id, callback);
      return id;
    },
    clearTimeout: id => timers.delete(id),
  };
  runInNewContext(outputText, context);
  const { readBubble, stopReading } = context.exports.useBubbleSpeech('기기 낭독');
  return { readBubble, stopReading, statuses, requests, alerts, timers, stop };
}

test('shows preparation until the device starts, with no deadline on an active reading', async () => {
  const speech = simulateReading();
  await speech.readBubble();
  assert.deepEqual(speech.statuses, ['preparing']);
  assert.equal(speech.timers.size, 1);
  speech.requests[0].onStart();
  speech.requests[0].onBoundary();
  assert.equal(speech.timers.size, 0);
  speech.requests[0].onDone();
  assert.deepEqual(speech.statuses, ['preparing', 'speaking', 'idle']);
  assert.deepEqual(speech.alerts, []);
});

test('a timed-out or canceled request cannot interrupt a later reading', async () => {
  const speech = simulateReading();
  await speech.readBubble();
  const lateTimer = [...speech.timers.values()][0];
  lateTimer();
  assert.equal(speech.stop.mock.callCount(), 1);
  assert.deepEqual(speech.alerts, ['읽기를 시작하지 못했어요']);
  await speech.readBubble();
  speech.requests[0].onStart();
  speech.requests[0].onDone();
  lateTimer();
  assert.deepEqual(speech.statuses, ['preparing', 'idle', 'preparing']);
  speech.stopReading();
  speech.requests[1].onBoundary();
  assert.equal(speech.timers.size, 0);
  assert.equal(speech.alerts.length, 1);
  assert.equal(speech.statuses.at(-1), 'idle');
});
