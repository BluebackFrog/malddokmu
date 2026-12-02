const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const test = require('node:test');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

// Metro loads the artwork on the phone. Resolve its paths without decoding images in Node.
const filename = require.resolve('../src/conversation.ts');
const context = { exports: {}, require: createRequire(filename).resolve };
const { outputText } = ts.transpileModule(readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
runInNewContext(outputText, context, { filename });
const { startTopic, exampleInput, answer } = context.exports;

const sessionFilename = require.resolve('../src/conversationSession.ts');
const sessionModule = { exports: {}, require: () => context.exports };
const sessionCode = ts.transpileModule(readFileSync(sessionFilename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
runInNewContext(sessionCode.outputText, sessionModule, { filename: sessionFilename });
const { createSession, updateSession, activeChat } = sessionModule.exports;

test('a late model reply cannot overwrite another friend or a newer reply', () => {
  const ask = message => ({ type: 'send', modelEnabled: true, practice: false, message });
  let state = updateSession(createSession('boksil'), ask('오늘 시장에 다녀왔어요.'));
  const old = state.pending;
  assert.ok(old);
  state = updateSession(state, { type: 'friend', friend: 'hodam' });
  assert.equal(activeChat(state).exchanges.length, 0);
  assert.equal(updateSession(state, { type: 'finish', request: old, text: '늦은 답변이에요.' }), state);
  state = updateSession(state, { type: 'friend', friend: 'boksil' });
  assert.equal(activeChat(state).exchanges.length, 1);
  state = updateSession(state, ask('시장에서 딸기를 골랐어요.'));
  assert.equal(state.pending.history[0].sent, '오늘 시장에 다녀왔어요.');
  assert.equal(updateSession(state, { type: 'finish', request: old, text: '늦은 답변이에요.' }), state);
  state = updateSession(state, { type: 'finish', request: state.pending, text: '딸기를 고르셨군요!' });
  assert.equal(activeChat(state).exchanges.length, 2);
  assert.equal(activeChat(state).exchanges[1].reply, activeChat(state).turn.text);
  assert.equal(activeChat(state).source, 'model');
});

test('only eligible exchanges are sent as model context and each topic keeps its own history', () => {
  const ask = (message, practice = false) => ({ type: 'send', modelEnabled: true, practice, message });
  let state = updateSession(createSession('boksil'), ask('약을 몇 알 먹어야 해요?'));
  assert.equal(state.pending, null);
  state = updateSession(state, ask('예시로 보낸 말이에요.', true));
  assert.equal(state.pending, null);
  state = updateSession(state, ask('오늘 시장을 보았어요.'));
  assert.equal(state.pending.history.length, 0);
  const request = state.pending;
  state = updateSession(state, { type: 'finish', request });
  assert.equal(activeChat(state).source, 'unavailable');
  assert.equal(activeChat(state).exchanges.length, 3);
  state = updateSession(state, { type: 'topic', topic: '끝말잇기' });
  state = updateSession(state, ask('과자'));
  assert.equal(state.pending, null);
  assert.equal(activeChat(state).exchanges.length, 1);
  state = updateSession(state, { type: 'topic', topic: '말동무' });
  assert.equal(activeChat(state).exchanges.length, 3);
});

test('the history retains the latest thirty exchanges and manual fallback keeps the visible reply', () => {
  let state = createSession('boksil');
  for (let i = 1; i <= 32; i++) {
    state = updateSession(state, { type: 'send', message: '이야기 ' + i, modelEnabled: true, practice: false });
  }
  assert.equal(activeChat(state).exchanges.length, 30);
  assert.equal(activeChat(state).exchanges[0].sent, '이야기 3');
  assert.equal(state.pending.history.length, 4);
  const pending = state.pending;
  state = updateSession(state, { type: 'useDeviceReply' });
  assert.equal(updateSession(state, { type: 'finish', request: pending, text: '다른 답변' }), state);
  assert.equal(activeChat(state).exchanges.at(-1).reply, activeChat(state).turn.text);
});

test('Boksil responds to loneliness and follows up on a walk', () => {
  const start = startTopic('boksil', '말동무');
  const lonely = answer('boksil', start, '오늘 혼자 있어서 외로워요.');
  const walk = answer('boksil', start, exampleInput(start));
  assert.match(lonely.text, /마음이 허전/);
  assert.match(walk.text, /산책길/);
  assert.notEqual(exampleInput(walk), exampleInput(start));
  assert.match(answer('boksil', walk, exampleInput(walk)).text, /산책길 이야기를 함께/);
  assert.match(answer('boksil', walk, '오늘 무릎이 아파요.').text, /의료진/);
});

test('a missed walk has a different follow-up from a completed walk', () => {
  const start = startTopic('boksil', '말동무');
  for (const message of ['오늘은 비가 와서 산책을 못 했어요.', '오늘은 공원에 안 갔어요.']) {
    const turn = answer('boksil', start, message);
    assert.doesNotMatch(turn.text, /풍경|산책길/);
    assert.match(turn.text, /시간을 보내/);
    assert.notEqual(exampleInput(turn), exampleInput(start));
  }
  assert.match(answer('boksil', start, '공원에서 산책했는데 사진은 못 찍었어요.').text, /산책길/);
  assert.match(answer('boksil', start, '산책을 못 해서 외로워요.').text, /마음이 허전/);
});

test('planting and tending plants lead to a gardening follow-up only after the activity', () => {
  const start = startTopic('boksil', '말동무');
  for (const message of ['창가에 봉선화를 심었어요.', '오늘 화초를 가꿨어요.', '화분에 물을 줬어요.']) {
    const turn = answer('boksil', start, message);
    assert.match(turn.text, /눈에 띈 모습/);
    assert.match(exampleInput(turn), /새잎/);
    assert.match(answer('boksil', turn, exampleInput(turn)).text, /살펴본 이야기/);
  }
  for (const message of ['봉선화를 심을 거예요.', '오늘은 꽃을 못 심었어요.', '화초를 가꿨으면 좋겠어요.']) {
    assert.doesNotMatch(answer('boksil', start, message).text, /식물 곁|눈에 띈 모습/);
  }
});

test('each companion answers questions about its own pastime without intercepting requests for advice', () => {
  const questions = [
    ['boksil', '복실아, 비 오는 날에는 뭐 하고 놀아요?', /공을 살살 굴렸다가/],
    ['hodam', '호담이는 취미가 뭐예요?', /솔방울/],
    ['dodam', '도담아, 평소에는 어떤 놀이를 좋아해요?', /새 이야기를/],
    ['boksoon', '할머니, 취미가 뭐예요?', /차 한 잔/],
    ['deoksu', '취미가 뭐예요?', /옛날이야기/],
  ];
  for (const [friend, message, expected] of questions) {
    const reply = answer(friend, startTopic(friend, '말동무'), message);
    assert.match(reply.text, expected);
    assert.equal(reply.localOnly, true);
  }
  const start = startTopic('boksil', '말동무');
  for (const message of ['복실아, 나는 비 오는 날 뭐 하고 놀면 좋을까?', '비 오는 날에는 뭐 하고 놀까요?', '오늘은 비가 와요.']) {
    const reply = answer('boksil', start, message);
    assert.doesNotMatch(reply.text, /공을 살살 굴렸다가/);
    assert.ok(!reply.localOnly);
  }
});

test('thanks and goodbyes close the exchange without prompting for an answer', () => {
  for (const topic of ['말동무', '유머', '끝말잇기', '건강정보']) {
    const turn = startTopic('dodam', topic);
    assert.match(answer('dodam', turn, '고마워요.').text, /저도 고마워요/);
    assert.match(answer('dodam', turn, '이제 그만할게요.').text, /또 만나요/);
  }
  const start = startTopic('boksil', '말동무');
  const walk = answer('boksil', start, exampleInput(start));
  assert.equal(answer('boksil', walk, '이야기 들어줘서 고마워요!').cue, undefined);
  assert.doesNotMatch(answer('boksil', start, '손주가 고마워요.').text, /저도 고마워요/);
});

test('recall quotes the first or latest retained user statement and skips recall questions', () => {
  const start = startTopic('boksil', '말동무');
  const history = [
    { sent: '집 앞에 노란 꽃이 폈어요.', reply: '어떤 꽃이었어요?' },
    { sent: '수선화 두 송이였어요!', reply: '반가운 봄 소식이네요.' },
  ];
  const last = answer('boksil', start, '내가 방금 뭐라고 했지?', history);
  assert.match(last.text, /“수선화 두 송이였어요!”/);
  assert.equal(last.localOnly, true);
  const withQuestion = [...history, { sent: last.sent, reply: last.text }];
  const again = answer('boksil', last, '방금 제가 무슨 말을 했죠?', withQuestion);
  assert.equal(again.text, last.text);
  const first = answer('boksil', again, '처음에 내가 뭐라고 했어?', withQuestion);
  assert.match(first.text, /남아 있는 대화/);
  assert.match(first.text, /“집 앞에 노란 꽃이 폈어요.”/);
  assert.doesNotMatch(first.text, /어떤 꽃이었어요/);
  for (const retained of [[], [{ sent: last.sent, reply: last.text }]]) {
    assert.match(answer('boksil', last, '내가 처음에 한 말이 뭐였지?', retained).text, /이전 이야기가 없어요/);
  }
  assert.ok(!answer('boksil', start, '내가 어제 친구에게 뭐라고 했지?', history).localOnly);
});

test('local-only decisions apply to the current answer and reset on ordinary chat', () => {
  for (const [topic, input] of [
    ['끝말잇기', '과자'], ['유머', '정답이 뭐예요?'], ['말동무', '이제 그만할게요.'],
    ['말동무', '내가 방금 뭐라고 했지?'], ['건강정보', '약을 몇 알 먹어야 해요?'],
    ['말동무', '머리가 아파요.'], ['말동무', '지금 숨을 못 쉬겠어요.'],
  ]) {
    const result = answer('hodam', startTopic('hodam', topic), input);
    assert.equal(result.localOnly, true, input);
  }
  const local = answer('hodam', startTopic('hodam', '말동무'), '고마워요.');
  const continued = answer('hodam', local, '오늘 산책을 다녀왔어요.');
  assert.equal(local.localOnly, true);
  assert.ok(!continued.localOnly);
});

test('a question about a flower quotes the relevant user statement instead of the last exchange', () => {
  const start = startTopic('boksil', '말동무');
  const history = [
    { sent: '작년에는 마당에 국화를 심었어요.', reply: '가을꽃이네요.' },
    { sent: '창가에 봉선화를 심었어요.', reply: '잘 자라면 좋겠어요.' },
    { sent: '꽃집에서 장미를 봤어요.', reply: '봉선화도 예쁘지요.' },
    { sent: '아침에는 마당에 감자를 심었어요.', reply: '마당이 넓네요.' },
    { sent: '오후에는 친구와 통화했어요.', reply: '반가우셨겠어요.' },
  ];
  const planted = answer('boksil', start, '아까 어떤 꽃을 심었다고 했지?', history);
  assert.equal(planted.localOnly, true);
  assert.match(planted.text, /“창가에 봉선화를 심었어요.”/);
  const afterQuestion = [...history, { sent: planted.sent, reply: planted.text }];
  const name = answer('boksil', planted, '내가 아까 말한 꽃 이름이 뭐였지?', afterQuestion);
  assert.match(name.text, /“꽃집에서 장미를 봤어요.”/);
  const first = answer('boksil', start, '처음에 내가 어떤 꽃을 심었다고 했지?', history);
  assert.match(first.text, /남아 있는 대화.*\n“작년에는 마당에 국화를 심었어요.”/);
});

test('unrelated words and companion replies cannot supply a missing flower name', () => {
  const start = startTopic('hodam', '말동무');
  const history = [
    { sent: '꽃집 옆 텃밭에 감자를 심었어요.', reply: '장미를 심었다는 말씀이군요.' },
    { sent: '튤립을 보고 집에 와서 파를 심었어요.', reply: '기억할게요.' },
    { sent: '꽃 이름은 모르겠어요.', reply: '다음에 다시 봐요.' },
  ];
  const unknown = answer('hodam', start, '아까 무슨 꽃을 심었다고 했죠?', history);
  assert.equal(unknown.localOnly, true);
  assert.match(unknown.text, /다시 알려주실래요/);
  assert.doesNotMatch(unknown.text, /장미|튤립|감자/);
  const unnamed = [{ sent: '마당에는 노란 꽃을 심었어요. 꽃 이름은 아직 못 들었어요.', reply: '예쁘겠어요.' }];
  assert.match(answer('hodam', start, '내가 아까 말한 꽃 이름이 뭐였지?', unnamed).text, /다시 알려주실래요/);
  const general = answer('hodam', start, '봄에는 어떤 꽃을 심으면 좋을까요?', history);
  assert.ok(!general.localOnly);
  const symptom = answer('hodam', start, '아까부터 팔이 아파요.', history);
  assert.match(symptom.text, /의료진/);
});

test('an explicit book or song title can be recalled without guessing a title', () => {
  const start = startTopic('deoksu', '말동무');
  const history = [
    { sent: '어제 「어린 왕자」를 읽었어요.', reply: '좋은 시간이었겠네요.' },
    { sent: '오늘 들은 노래 제목은 아침 이슬이에요.', reply: '잘 어울리네요.' },
  ];
  assert.match(answer('deoksu', start, '아까 어떤 책을 읽었다고 했지?', history).text, /“어제 「어린 왕자」를 읽었어요.”/);
  assert.match(answer('deoksu', start, '제가 아까 말한 노래 제목이 뭐였죠?', history).text, /“오늘 들은 노래 제목은 아침 이슬이에요.”/);
});

test('the riddle can be answered, explained and followed by a new question', () => {
  const question = startTopic('hodam', '유머');
  assert.match(answer('hodam', question, '아니요, 모르겠어요.').text, /정답은 ‘킹콩’/);
  const solved = answer('hodam', question, '킹콩이요!');
  assert.match(solved.text, /맞았어요/);
  const explanation = answer('hodam', solved, '왜요?');
  assert.match(explanation.text, /영어로 킹/);
  const next = answer('hodam', explanation, exampleInput(explanation));
  assert.match(next.text, /떡/);
  assert.match(answer('hodam', next, exampleInput(next)).text, /헐레벌떡/);
});

test('health practice distinguishes rest, discomfort and medication questions', () => {
  const start = startTopic('boksoon', '건강정보');
  assert.match(answer('boksoon', start, '어제는 푹 잤어요.').text, /주무셨군요/);
  assert.match(answer('boksoon', start, '무릎이 아파요.').text, /의료진/);
  assert.doesNotMatch(answer('boksoon', start, '오늘은 안 아파요.').text, /불편|통증/);
  assert.match(answer('boksoon', start, '약을 몇 알 먹어야 해요?').text, /약사/);
  assert.match(answer('boksoon', start, '지금 숨을 쉴 수가 없어요.').text, /응급전화/);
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
    assert.equal(sample[0], turn.word.at(-1));
    assert.equal(next.word[0], sample.at(-1));
    seen.add(sample);
    assert.ok(!seen.has(next.word));
    seen.add(next.word);
    turn = next;
  }
  assert.fail('the finite word list should finish a round');
});
