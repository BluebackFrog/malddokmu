const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

const filename = require.resolve('../src/dictation.ts');
const { outputText } = ts.transpileModule(readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});

function loadDictation(platform, startActivityAsync) {
  const imports = [];
  const context = {
    exports: {},
    require(name) {
      imports.push(name);
      if (name === 'react-native') return { Platform: { OS: platform } };
      assert.equal(name, 'expo-intent-launcher');
      return { startActivityAsync, ResultCode: { Success: -1, Canceled: 0 } };
    },
  };
  runInNewContext(outputText, context, { filename });
  return { dictateKorean: context.exports.dictateKorean, imports };
}

test('Android requests Korean free-form dictation and returns the first usable phrase', async t => {
  const startActivity = t.mock.fn(async () => ({
    resultCode: -1,
    extra: { 'android.speech.extra.RESULTS': [null, '  ', '  오늘 산책을 다녀왔어요  ', '다른 후보'] },
  }));
  const { dictateKorean } = loadDictation('android', startActivity);
  assert.equal(await dictateKorean(), '오늘 산책을 다녀왔어요');
  assert.equal(startActivity.mock.callCount(), 1);
  const [action, { extra }] = startActivity.mock.calls[0].arguments;
  assert.equal(action, 'android.speech.action.RECOGNIZE_SPEECH');
  assert.deepEqual({ ...extra }, {
    'android.speech.extra.LANGUAGE': 'ko-KR',
    'android.speech.extra.LANGUAGE_MODEL': 'free_form',
    'android.speech.extra.PREFER_OFFLINE': true,
    'android.speech.extra.MAX_RESULTS': 1,
  });
});

test('cancel returns null while empty results and recognizer failures surface distinct errors', async () => {
  const run = result => loadDictation('android', async () => result).dictateKorean();
  assert.equal(await run({ resultCode: 0 }), null);
  await assert.rejects(run({ resultCode: -1 }), { code: 'empty' });
  await assert.rejects(run({ resultCode: -1, extra: { 'android.speech.extra.RESULTS': [' '] } }), { code: 'empty' });
  await assert.rejects(run({ resultCode: 1 }), { code: 'empty', message: /들린 말이 없어요/ });
  await assert.rejects(run({ resultCode: 4 }), { code: 'failed', message: /음성 서비스에 연결/ });
  await assert.rejects(run({ resultCode: 2 }), { code: 'failed' });
});

test('unsupported platforms can use the app without loading an Android native module', async () => {
  for (const platform of ['ios', 'web']) {
    const { dictateKorean, imports } = loadDictation(platform);
    await assert.rejects(dictateKorean(), { code: 'unavailable' });
    assert.ok(!imports.includes('expo-intent-launcher'));
  }
});
