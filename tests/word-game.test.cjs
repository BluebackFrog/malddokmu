const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

require.extensions['.ts'] = (module, file) => {
  const compiled = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  module._compile(compiled.outputText, file);
};
// 단어 규칙만 실행할 때는 Metro의 캐릭터 이미지 번호를 쓰지 않는다.
require.extensions['.webp'] = module => { module.exports = 0; };

const { startTopic, exampleInput, answer } = require('../src/conversation.ts');
const start = () => startTopic('boksil', '끝말잇기');
const play = (turn, word) => answer('boksil', turn, word);

test('첫 차례와 잘못된 입력 뒤에도 같은 글자에서 계속한다', () => {
  const initial = start();
  assert.equal(exampleInput(initial), '과자');
  for (const input of ['', '차', '기차', '과1']) {
    const invalid = play(initial, input);
    assert.equal(invalid.word, '사과');
    assert.deepEqual(invalid.usedWords, ['사과']);
    assert.equal(play(invalid, '  과자  ').word, '자두');
  }
  assert.deepEqual(initial.usedWords, ['사과']);
});

test('다시 돌아온 글자에서 사람과 말동무 모두 쓴 단어를 건너뛴다', () => {
  let turn = start();
  for (const word of ['과일', '기차', '표지', '도시', '계단', '어부', '채소']) {
    turn = play(turn, word);
  }
  assert.equal(turn.word, '소나기');
  const repeat = play(turn, '기차');
  assert.match(repeat.text, /이미/);
  assert.deepEqual(repeat.usedWords, turn.usedWords);
  assert.equal(repeat.word, '소나기');

  const hint = exampleInput(repeat);
  assert.ok(hint.startsWith('기') && !turn.usedWords.includes(hint));
  const next = play(repeat, '기계');
  assert.ok(next.word.startsWith('계') && next.word !== '계단');
  assert.equal(new Set(next.usedWords).size, next.usedWords.length);
});

test('한 판을 마치면 새 사과에서 예전 단어를 다시 쓸 수 있다', () => {
  const turn = play(start(), '과자');
  const restarted = play(turn, '두릅');
  assert.equal(restarted.word, '사과');
  assert.deepEqual(restarted.usedWords, ['사과']);
  assert.equal(exampleInput(restarted), '과자');
  assert.equal(play(restarted, '과자').word, '자두');
});

test('이전 상태와 비어 있는 상태에서 올바른 예시만 고른다', () => {
  const legacy = { ...start(), word: '자두' };
  delete legacy.usedWords;
  assert.equal(exampleInput(legacy), '두부');
  assert.ok(play(legacy, '두부').usedWords.includes('자두'));
  assert.equal(exampleInput({ ...legacy, word: '' }), '과자');
  assert.equal(exampleInput({ ...legacy, word: '터널' }), '');
  const exhausted = { ...legacy, usedWords: [] };
  // 목록에 있는 예시를 모두 쓴 경우에도 사용자가 직접 다른 단어를 낼 수 있다.
  while (true) {
    const hint = exampleInput(exhausted);
    if (!hint) break;
    assert.ok(hint.startsWith('두') && !exhausted.usedWords.includes(hint));
    exhausted.usedWords.push(hint);
  }
  assert.match(play(exhausted, '두루미').text, /졌어요/);
});
