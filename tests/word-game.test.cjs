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

const { startTopic, exampleInput, answer, canRequestHint, wordChainStartPhrase } = require('../src/conversation.ts');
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

test('이전 버전의 단어 목록을 복구하고 예시를 다 쓰면 새 판을 제안한다', () => {
  const legacy = { ...start(), word: '자두' };
  delete legacy.usedWords;
  assert.equal(exampleInput(legacy), '두부');
  const continued = play(legacy, '두부');
  assert.deepEqual(continued.usedWords.slice(0, 3), ['사과', '자두', '두부']);
  assert.equal(exampleInput({ ...legacy, word: '' }), '과자');

  const exhausted = { ...legacy, usedWords: ['사과', '자두'] };
  let hint = exampleInput(exhausted);
  while (hint !== '새 판') {
    assert.ok(hint.startsWith('두') && !exhausted.usedWords.includes(hint));
    exhausted.usedWords.push(hint);
    hint = exampleInput(exhausted);
  }
  assert.match(play(exhausted, '힌트 좀 주세요.').text, /새 판/);
  assert.deepEqual(play(exhausted, hint).usedWords, ['사과']);
});

test('unknown words keep the same turn and known nouns can finish or continue a round', () => {
  const start = startTopic('boksil', '끝말잇기');
  const afterSnack = answer('boksil', start, '과자');
  for (const [turn, unknown] of [[start, '과뿡뿡'], [afterSnack, '두뿡뿡'], [afterSnack, '두르륵']]) {
    const retry = answer('boksil', turn, unknown);
    assert.match(retry.text, /목록에서는 확인하기 어려워요/);
    assert.doesNotMatch(retry.text, /틀렸|없는 단어|졌어요|새 판/);
    assert.equal(retry.usedWords, turn.usedWords);
    assert.equal(retry.word, turn.word);
  }
  for (const [lastWord, noun] of [['지도', '도서관'], ['사과', '과학자'], ['자두', '두꺼비'], ['일기', '기술자']]) {
    const turn = { ...start, word: lastWord, usedWords: [lastWord] };
    const next = answer('boksil', turn, noun);
    assert.equal(next.usedWords.at(-2), noun);
    assert.equal(next.word[0], noun.at(-1));
  }
  assert.match(answer('boksil', afterSnack, '두뇌').text, /제가 졌어요/);
  for (const command of ['새 판', '새판!', '새  판']) {
    const restarted = answer('boksil', afterSnack, command);
    assert.deepEqual(restarted.usedWords, start.usedWords);
    assert.equal(restarted.sent, command);
  }
  assert.equal(answer('boksil', afterSnack, '새판짜기').usedWords, afterSnack.usedWords);
});

test('word chains allow the next initial sound in either player’s turn and prefer an unused literal match', () => {
  const start = startTopic('hodam', '끝말잇기');
  const play = (turn, word) => answer('hodam', turn, word);
  const glass = play(play(start, '과자'), '두유');
  assert.equal(glass.word, '유리');
  assert.equal(wordChainStartPhrase(glass.word), '‘리’ 또는 ‘이’로');
  assert.equal(exampleInput(glass), '리본');
  assert.match(play(glass, '힌트를 하나만 주세요.').text, /‘리’로 시작.*ㄹ · ㅂ/s);
  assert.equal(play(glass, '리본').word, '본보기');
  assert.equal(play(glass, '이불').word, '불고기');
  const history = play(play(start, '과일'), '기능');
  assert.equal(history.word, '능력');
  assert.equal(wordChainStartPhrase(history.word), '‘력’ 또는 ‘역’으로');
  assert.equal(exampleInput(history), '역사');
  const hint = play(history, '힌트 좀 주세요.');
  assert.match(hint.text, /‘역’으로 시작.*ㅇ · ㅅ/s);
  assert.equal(hint.usedWords, history.usedWords);
  assert.equal(play(hint, '역사').usedWords.at(-2), '역사');
  const target = play(start, '과녁');
  assert.equal(target.word, '역사');
  assert.match(play(target, '사과').text, /이미 나온/);
  const blocked = { ...glass, usedWords: [...glass.usedWords, '이불'] };
  assert.match(play(blocked, '이불').text, /이미 나온/);
  assert.equal(wordChainStartPhrase('연결'), '‘결’로');
  assert.equal(wordChainStartPhrase('선로'), '‘로’ 또는 ‘노’로');
  assert.equal(wordChainStartPhrase('남녀'), '‘녀’ 또는 ‘여’로');
  assert.equal(wordChainStartPhrase('활동'), '‘동’으로');
  assert.equal(wordChainStartPhrase('무역'), '‘역’으로');
  assert.match(play({ ...start, word: '무역' }, '력사').text, /‘역’으로 시작/);
});

test('polite word submissions play the dictionary noun while preserving what the user actually said', () => {
  const start = startTopic('deoksu', '끝말잇기');
  for (const message of ['과자예요.', '과자입니다!', '과자요']) {
    const turn = answer('deoksu', start, message);
    assert.equal(turn.word, '자두');
    assert.equal(turn.usedWords[1], '과자');
    assert.equal(turn.sent, message);
  }
  for (const [previous, message, noun] of [['정원', '원숭이요.', '원숭이'], ['사과', '과일이요.', '과일'], ['작가', '가요', '가요']]) {
    const turn = answer('deoksu', { ...start, word: previous, usedWords: [previous] }, message);
    assert.equal(turn.usedWords.at(-2), noun);
  }
  const repeated = { ...start, usedWords: ['사과', '과자'] };
  assert.match(answer('deoksu', repeated, '과자예요.').text, /이미 나온/);
  assert.match(answer('deoksu', start, '과뿡뿡이에요.').text, /단어 목록에서는 확인하기 어려워요/);
});

test('word-chain practice never repeats a word within a round', () => {
  let turn = startTopic('dodam', '끝말잇기');
  const seen = new Set([turn.word]);
  assert.equal(answer('dodam', turn, '바나나').word, turn.word);
  assert.equal(answer('dodam', turn, '과자!').word, '자두');
  for (let step = 0; step < 60; step++) {
    const repeated = [...seen].find(word => word.startsWith(turn.word.at(-1)));
    if (repeated) {
      const retry = answer('dodam', turn, repeated);
      assert.match(retry.text, /이미 나온/);
      assert.equal(retry.word, turn.word);
      assert.equal(retry.usedWords.length, seen.size);
    }
    const sample = exampleInput(turn);
    assert.ok(!seen.has(sample));
    const next = answer('dodam', turn, sample.normalize('NFD'));
    if (next.usedWords.length === 1) {
      assert.ok(step >= 7, 'practice should get past the old repeated word');
      assert.equal(next.word, '사과');
      return;
    }
    assert.ok(wordChainStartPhrase(turn.word).includes('‘' + sample[0] + '’'));
    assert.ok(wordChainStartPhrase(sample).includes('‘' + next.word[0] + '’'));
    seen.add(sample);
    assert.ok(!seen.has(next.word));
    seen.add(next.word);
    turn = next;
  }
  assert.equal(seen.size, 121);
});

test('a requested hint gives a clue and keeps the word or riddle available to solve', () => {
  const start = startTopic('deoksu', '끝말잇기');
  assert.equal(canRequestHint(start), true);
  const clue = answer('deoksu', start, '힌트 좀 주세요.');
  assert.equal(canRequestHint(clue), false);
  assert.match(clue.text, /2글자.* 초성은 ㄱ · ㅈ/);
  assert.doesNotMatch(clue.text, /과자/);
  assert.equal(clue.usedWords, start.usedWords);
  assert.match(answer('deoksu', clue, '과자').text, /자두/);
  const riddle = startTopic('deoksu', '유머');
  assert.equal(canRequestHint(riddle), true);
  assert.equal(canRequestHint(answer('deoksu', riddle, '킹콩')), false);
  assert.equal(canRequestHint(startTopic('deoksu', '건강정보')), false);
  for (const prompt of ['힌트 하나 주세요.', '도움말 주세요.', '힌트를 하나만 주세요.', '힌트가 더 필요해요.', '도움말을 조금만 주세요.']) {
    const hint = answer('deoksu', riddle, prompt);
    assert.match(hint.text, /영어로/);
    assert.doesNotMatch(hint.text, /킹콩/);
    assert.ok(!hint.jokeRevealed);
    assert.match(answer('deoksu', hint, '킹콩').text, /맞았어요/);
    assert.match(answer('deoksu', hint, '정답이 뭐예요?').text, /정답은 ‘킹콩’/);
  }
  assert.match(answer('deoksu', riddle, '힌트 말고 정답을 알려 주세요.').text, /정답은 ‘킹콩’/);
});

test('각 친구의 말투가 기능 첫 대사, 게임 진행과 힌트, 건강 답변에도 이어진다', () => {
  const voices = { hodam: /슈|유/, dodam: /유/, boksoon: /잉|구먼/, deoksu: /이소|예[.!?]|니더|니꺼/ };
  for (const [friend, accent] of Object.entries(voices)) {
    const game = startTopic(friend, '끝말잇기');
    const quiz = startTopic(friend, '유머');
    const health = startTopic(friend, '건강정보');
    const hand = answer(friend, health, '손은 어떻게 씻으면 좋을까요?');
    const more = answer(friend, hand, '몇 초나 씻어야 해요?');
    const solved = answer(friend, quiz, '킹콩');
    for (const turn of [game, quiz, health, answer(friend, game, '과자'), answer(friend, game, '힌트 주세요.'),
      answer(friend, game, '바나나'), answer(friend, quiz, '힌트 주세요.'), solved, answer(friend, solved, '왜요?'),
      answer(friend, solved, '하나 더'), hand, more]) {
      assert.match(turn.text, accent, friend + ' ' + turn.text);
    }
    assert.equal(hand.healthSource, 'hands');
    assert.equal(more.healthSource, 'hands');
    assert.match(more.text, /20초 이상/);
    assert.equal(answer(friend, game, '과자').word, '자두');
  }
});
