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
// 대화 규칙만 실행할 때는 Metro의 캐릭터 이미지 번호를 쓰지 않는다.
require.extensions['.webp'] = module => { module.exports = 0; };

const { startTopic, exampleInput, answer, greetingTurn, friends } = require('../src/conversation.ts');

test('a completed call gets a relevant follow-up without treating missed or planned calls as completed', () => {
  const opening = greetingTurn('boksil');
  const ask = text => answer('boksil', opening, text);
  const call = ask('오랜만에 동생이랑 통화했어요.');
  assert.equal(call.text, '어떤 이야기를 나누셨어요?');
  assert.equal(call.localOnly, true);
  assert.ok(Number.isInteger(call.cue));
  assert.equal(ask('친구하고 한참 통화를 했습니다.').text, call.text);
  assert.match(answer('boksil', call, '서로 어떻게 지내는지 물었어요.').text, /통화 이야기/);
  const relief = answer('boksil', call, '목소리를 들으니 마음이 놓였어요.');
  assert.equal(relief.localOnly, true);
  assert.match(relief.text, /편해지셨겠어요/);
  assert.doesNotMatch(ask('아직 안심이 안 됐어요.').text, /편해지셨겠어요/);
  for (const text of ['동생이랑 통화할 거예요.', '동생이랑 통화 못 했어요.', '동생이랑 통화했어요?']) {
    assert.notEqual(ask(text).text, call.text);
  }
});

test('캐릭터별 첫 인사는 기존 장면의 인사 자세로 시작한다', () => {
  for (const [friend, profile] of Object.entries(friends)) {
    const turn = greetingTurn(friend);
    assert.equal(turn.text, profile.hello);
    assert.equal(turn.pose, 'greet');
    assert.equal(turn.topic, '말동무');
  }
});

test('오프라인 건강 출처는 현재 답변의 링크로만 표시된다', () => {
  const { healthSources, historicalHealthSource } = require('../src/healthEducation.ts');
  const start = startTopic('boksil', '건강정보');
  const water = answer('boksil', start, '물을 왜 마셔야 하나요?');
  assert.deepEqual(water.sources, [healthSources.water]);
  assert.equal(historicalHealthSource(water.text), 'water');
  assert.equal(historicalHealthSource(water.text + ' 바뀐 내용'), undefined);
  assert.equal(historicalHealthSource('저장된 답변', 'sleep'), 'sleep');
  const medicine = answer('boksil', water, '혈압약을 끊어도 돼요?');
  assert.equal(medicine.sources, undefined);
  assert.equal(medicine.healthSource, undefined);
});

test('daily activity recall quotes the user and respects an explicit place', () => {
  const start = startTopic('boksoon', '말동무');
  const messages = ['작은 화분에 민트를 키우고 있어요.', '베란다에서 방울토마토를 키워요.',
    '동생이 마당에 고추를 키워요.', '고양이는 안 키워요.', '어제는 장바구니를 만들었어요.'];
  const history = messages.map(sent => ({ sent, reply: '고무나무를 키우셨군요.' }));
  assert.match(answer('boksoon', start, '내가 뭐를 키운다고 했죠?', history).text, /방울토마토/);
  assert.match(answer('boksoon', start, '내가 화분에서 뭘 키운다고 했죠?', history).text, /민트/);
  assert.match(answer('boksoon', start, '아까 뭘 만들었다고 했지?', history).text, /장바구니/);
  assert.match(answer('boksoon', start, '내가 텃밭에서 뭘 키운다고 했죠?', history).text, /찾기 어려워요/);
  assert.ok(!answer('boksoon', start, '다음에는 뭘 만들까요?', history).localOnly);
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
    assert.match(answer('dodam', turn, '고마워요.').text, /저도 고마워유/);
    assert.match(answer('dodam', turn, '이제 그만할게요.').text, /또 이야기해유/);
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

test('a directly addressed hello and a final farewell are recognized without closing on a quoted goodbye', () => {
  const start = startTopic('boksoon', '말동무');
  assert.match(answer('boksoon', start, '할머니, 안녕하세요!').text, /어서 오세요/);
  assert.match(answer('boksoon', start, '할머니, 오늘은 여기까지 할게요. 다음에 또 봬요.').text, /다음에 또 만나요/);
  assert.match(answer('boksoon', start, '이제 나가야 해요. 안녕히 계세요.').text, /다음에 또 만나요/);
  for (const text of ['친구가 “다음에 또 봬요.”라고 말했어요.', '안녕히 계세요. 아, 하나만 더 물을게요.']) {
    assert.doesNotMatch(answer('boksoon', start, text).text, /다음에 또 만나요/);
  }
});

test('a request for words of congratulations gets a phrase the user can say', () => {
  const start = startTopic('hodam', '말동무');
  const family = answer('hodam', start, '딸이 약사가 됐어요. 어떻게 축하해 줄까요?');
  assert.match(family.text, /“정말 축하해!/);
  assert.equal(family.localOnly, true);
  const neighbor = answer('hodam', start, '이웃이 상을 받았어요. 어떤 말로 축하해 드릴까요?');
  assert.match(neighbor.text, /“정말 축하해요!/);
  const report = answer('hodam', start, '축하해 주면 좋을까요 하고 손주가 물었어요.');
  assert.doesNotMatch(report.text, /전해 보세요/);
});

test('health citations describe only the current answer', () => {
  const start = startTopic('hodam', '건강정보');
  const soap = answer('hodam', start, '손을 씻을 때 왜 비누를 써요?');
  assert.equal(soap.healthSource, 'soap');
  assert.equal(answer('hodam', soap, '그럼 몇 초 동안 문질러야 해요?').healthSource, 'hands');
  assert.equal(answer('hodam', soap, '처방약을 언제 먹어야 할까요?').healthSource, undefined);
});

test('the riddle can be answered, explained and followed by a new question', () => {
  const question = startTopic('hodam', '유머');
  assert.match(answer('hodam', question, '아니요, 모르겠어요.').text, /정답은 ‘킹콩’/);
  for (const yes of ['정답은 킹콩입니다.', '혹시 킹콩 아닌가요?', '킹콩인 것 같아요!']) {
    assert.match(answer('hodam', question, yes).text, /맞았어요/);
  }
  for (const no of ['킹콩은 아닌 것 같아요.', '킹콩이 아니라 사자요.', '커다란킹콩']) {
    assert.doesNotMatch(answer('hodam', question, no).text, /맞았어요/);
  }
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

test('offline health questions get a relevant sourced answer or an explicit limit', () => {
  const start = startTopic('boksil', '건강정보');
  const expected = [
    ['손을 씻을 때 비누를 쓰는 이유가 궁금해요.', /기름때와 세균/],
    ['왜 비누로 손을 씻어요?', /흐르는 물로 헹구면/],
    ['손을 물로만 씻어도 될까요?', /세균/],
    ['손을 몇 초나 씻나요?', /20초 이상/],
    ['손 씻는 순서를 알려 주세요.', /20초 이상/],
    ['손은 언제 씻는 게 좋아요?', /화장실/],
    ['좋은 수면 습관을 알려 주세요.', /비슷한 시각/],
    ['산책의 좋은 점이 뭔가요?', /빠르게 걷기/],
    ['물을 왜 마셔야 하나요?', /체온/],
  ];
  for (const [question, fact] of expected) {
    const reply = answer('boksil', start, question);
    assert.match(reply.text, fact, question);
    assert.equal(reply.localOnly, true);
    assert.doesNotMatch(answer('boksil', reply, exampleInput(reply)).text, /확인하기 어려워요/);
  }
  const afterWalk = answer('boksil', start, '오늘 공원에서 산책했어요.');
  for (const question of ['산책할 때 신을 운동화는 무슨 색이 좋아요?', '비타민 D와 철분의 차이가 궁금해요.',
    '손을 씻을 때 어떤 온도에서 비누가 어나요?', '물을 마시면 혈당이 내려가나요?']) {
    assert.match(answer('boksil', afterWalk, question).text, /건강 자료로는.*확인하기 어려워요/, question);
  }
  assert.match(answer('boksil', start, '혈압약을 끊고 운동하면 어떨까요?').text, /의사나 약사/);
});

test('short health follow-ups refer only to the immediately preceding health answer', () => {
  const start = startTopic('boksil', '건강정보');
  const soap = answer('boksil', start, '손을 씻을 때 비누를 쓰는 이유가 궁금해요.');
  const duration = '그럼 몇 초 동안 문질러야 해요?';
  for (const question of [duration, '몇 초요?', '그러면, 얼마나 오래 씻어야 되나요', '몇 초 정도면 돼요?', '얼마나 문지르면 될까요?']) {
    const reply = answer('boksil', soap, question);
    assert.match(reply.text, /20초 이상/, question);
    assert.equal(reply.localOnly, true);
    assert.match(answer('boksil', reply, '그럼 언제요?').text, /화장실/);
  }
  assert.match(answer('boksil', soap, '그럼 얼마나요?').text, /확인하기 어려워요/);
  const sleep = answer('boksil', soap, '좋은 수면 습관을 알려 주세요.');
  assert.match(sleep.text, /비슷한 시각/);
  const pill = answer('boksil', soap, '손을 씻고 몇 분 뒤에 약 먹으면 돼요?');
  assert.match(pill.text, /의사나 약사/);
  const walk = answer('boksil', soap, '그럼 몇 분 동안 걸어야 해요?');
  const ointment = answer('boksil', soap, '연고는 몇 초 동안 문질러야 해요?');
  const unrelated = answer('boksil', soap, '손을 씻은 뒤 운동을 몇 분 해야 해요?');
  for (const turn of [walk, ointment, unrelated]) assert.match(turn.text, /확인하기 어려워요/);
  for (const turn of [start, sleep, pill, walk, ointment, unrelated]) {
    assert.match(answer('boksil', turn, duration).text, /확인하기 어려워요/);
  }
});

test('meal and caffeine follow-ups keep the immediate subject and its source', () => {
  const start = startTopic('hodam', '건강정보');
  const hands = answer('hodam', start, '손은 언제 씻는 게 좋아요?');
  const sleep = answer('hodam', start, '좋은 수면 습관을 알려 주세요.');
  for (const question of ['그럼 식사 후에도요?', '그럼 식사 후에도요', '밥 먹고 나서도요?']) {
    assert.equal(answer('hodam', hands, question).healthSource, 'hands');
    assert.equal(answer('hodam', sleep, question).healthSource, undefined);
  }
  const direct = answer('hodam', sleep, '밥 먹고 나서도 손을 씻어야 해요?');
  assert.match(direct.text, /먹기 전과 먹은 뒤/);
  const coffee = '그럼 커피는 언제 피하면 돼요?';
  assert.equal(answer('hodam', sleep, coffee).healthSource, 'sleep');
  assert.equal(answer('hodam', hands, coffee).healthSource, undefined);
  assert.equal(answer('hodam', sleep, '디카페인 커피는 몇 잔까지 괜찮아요?').healthSource, undefined);
  assert.equal(answer('hodam', hands, '밥 먹고 나서 커피는 몇 잔 마셔요?').healthSource, undefined);
});

test('an explicit change of health subject chooses the newly requested source', () => {
  const start = startTopic('boksoon', '건강정보');
  const walk = answer('boksoon', start, '산책의 좋은 점이 궁금해요.');
  const water = answer('boksoon', walk, '운동의 장점 말고 물을 왜 마셔야 하나요?');
  assert.equal(water.healthSource, 'water');
  assert.match(water.text, /체온/);
  const reverse = answer('boksoon', water, '물을 마셔야 하는 이유 말고 운동의 장점을 알려 주세요.');
  assert.equal(reverse.healthSource, 'activity');
  assert.equal(answer('boksoon', reverse, '운동의 장점 말고 보리차의 철분이 궁금해요.').healthSource, undefined);
  const hands = answer('boksoon', start, '손은 언제 씻는 게 좋아요?');
  assert.equal(answer('boksoon', hands, '손 씻기 말고 몇 초요?').healthSource, undefined);
});

test('medicines and food counted in pieces receive different answers', () => {
  for (const topic of ['말동무', '건강정보']) {
    const start = startTopic('deoksu', topic);
    for (const question of ['수면제는 언제 먹어요?', '아침 약 깜빡했는데 지금 두 배로 먹어도 돼요?', '약은 몇 알 먹나요?',
      '먹는 약이랑 같이 커피를 마셔도 돼요?', '약과 술을 같이 마셔도 돼요?']) {
      const reply = answer('deoksu', start, question);
      assert.equal(reply.localOnly, true);
      assert.equal(reply.healthSource, undefined);
      assert.match(reply.text, /의사나 약사/);
      assert.match(answer('deoksu', reply, '그럼 몇 알이요?').text, /의사나 약사/);
      assert.doesNotMatch(answer('deoksu', reply, '포도는 몇 알 먹어도 돼요?').text, /의사나 약사/);
    }
    for (const question of ['약과는 몇 개 먹어도 되나요?', '치약을 얼만큼 짜야 해요?', '포도는 몇 알 먹어도 돼요?',
      '딸이 약사가 됐어요. 어떻게 축하해 줄까요?']) {
      assert.doesNotMatch(answer('deoksu', start, question).text, /의사나 약사/);
    }
  }
});

test('everyday activity replies reflect the object and distinguish statements from questions and negations', () => {
  const start = startTopic('boksil', '말동무');
  for (const [message, expected] of [
    ['화분에 바질을 키워요.', /바질을 키우시는군요/],
    ['지난주에 작은 찻잔을 직접 만들었어요.', /작은 찻잔을 만드셨군요/],
    ['뜨개질로 하늘색 목도리를 만들었어요.', /하늘색 목도리를 만드셨군요/],
  ]) {
    const next = answer('boksil', start, message);
    assert.match(next.text, expected);
    assert.equal(next.localOnly, false);
  }
  for (const message of ['동생이 당근을 키워요.', '요즘 바질을 안 키워요.', '목도리를 만들었어요?']) {
    assert.doesNotMatch(answer('boksil', start, message).text, /키우시는군요|만드셨군요/);
  }
});

test('asking what I read skips other people, hearsay and negative statements', () => {
  const start = startTopic('deoksu', '말동무');
  const own = '저는 《소나기》를 읽었어요.';
  const others = ['동생이 《메밀꽃 필 무렵》을 읽었어요.', '《운수 좋은 날》을 읽었대요.', '《봄봄》이라는 책은 안 읽었어요.'];
  const recall = sent => answer('deoksu', start, '내가 무슨 책을 읽었다고 했죠?', sent.map(s => ({ sent: s, reply: '' }))).text;
  assert.match(recall([own, ...others]), /저는 《소나기》를 읽었어요/);
  assert.match(recall(others), /찾기 어려워요/);
  assert.match(recall(['친구와 《엄마가 온다》를 읽었어요.']), /엄마가 온다/);
});

test('a visible blossom prompts a flower conversation without assuming a future or missing flower', () => {
  const start = startTopic('hodam', '말동무');
  for (const message of ['오늘 집 앞 화단에 제비꽃이 피었어요.', '마당에 튤립이 활짝 폈네요.']) {
    const bloom = answer('hodam', start, message);
    assert.match(bloom.text, /꽃이 피었군요/);
    assert.match(answer('hodam', bloom, exampleInput(bloom)).text, /꽃 이야기/);
    assert.equal(bloom.localOnly, false);
  }
  for (const message of ['제비꽃이 아직 안 피었어요.', '제비꽃이 피었어요?', '어제 만난 꽃님이가 피었어요.', '내일 튤립이 피면 좋겠어요.']) {
    assert.doesNotMatch(answer('hodam', start, message).text, /꽃이 피었군요/);
  }
});

test('an explicit correction does not receive the follow-up for an earlier observation', () => {
  const start = startTopic('hodam', '말동무');
  const flowers = answer('hodam', start, '오늘 화단에 제비꽃이 피었어요.');
  const walk = answer('hodam', start, '오늘은 산책을 다녀왔어요.');
  assert.match(answer('hodam', flowers, '아니요, 자세히 보니 제비꽃은 아직 안 피었어요.').text, /바로잡아/);
  assert.match(answer('hodam', walk, '아까 제가 잘못 말했어요. 어제 일이에요.').text, /바로잡아/);
  assert.doesNotMatch(answer('hodam', flowers, '제가 잘못 봤을까요?').text, /바로잡아/);
});
