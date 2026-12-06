// 서버 경로를 그대로 실행하고, 유료 모델 응답만 고정해 검증한다.
const { afterEach, beforeEach, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

require.extensions['.ts'] = (module, file) => {
  const source = fs.readFileSync(file, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  module._compile(compiled.outputText, file);
};

const { POST } = require('../src/app/api/chat+api.ts');
const { requestReply } = require('../src/chat.ts');
const trial = require('../src/server/trial.ts');
const { setSession } = require('../src/auth/state.ts');
beforeEach(t => {
  const user = { id: 'test-member', provider: 'kakao', name: '가상 사용자' };
  t.mock.method(trial, 'completeTurn', async (_request, prepare) => (await prepare()).answer());
  setSession({ user, token: 'a'.repeat(64), expiresAt: Date.now() + 60000 });
});
const originalFetch = global.fetch;
const originalKey = process.env.OPENAI_API_KEY;
afterEach(() => {
  global.fetch = originalFetch;
  if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = originalKey;
});

const url = 'https://health.kdca.go.kr/example';
const source = { type: 'url_citation', title: '질병관리청', url };
const message = (text, annotations = []) => ({
  type: 'message', content: [{ type: 'output_text', text, annotations }],
});
const decision = (category, text = '') => [message(JSON.stringify({ category, text }))];
const search = { type: 'web_search_call', status: 'completed' };
const user = content => ({ role: 'user', content });
const assistant = content => ({ role: 'assistant', content });

async function run(topic, messages, outputs, { status = 200, key = 'test-only' } = {}) {
  const calls = [];
  process.env.OPENAI_API_KEY = key;
  global.fetch = async (_url, options) => {
    calls.push(JSON.parse(options.body));
    const output = outputs.shift();
    if (!output) throw Error('예상하지 않은 추가 호출');
    return Response.json({ status: 'completed', output }, { status });
  };
  const response = await POST(new Request('http://localhost/api/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ friend: 'hodam', topic, messages }),
  }));
  return { status: response.status, body: await response.json(), calls };
}

for (const topic of ['말동무', '유머']) {
  test(`${topic} 지침과 캐릭터·길이 설정, 검색 없이 대화 맥락 전달`, async () => {
    const history = [assistant('왕이 넘어지면?'), user('정답이 뭐예요?')];
    const result = await run(topic, history, [[message('킹콩이에유.')]]);
    assert.equal(result.status, 200);
    assert.equal(result.calls.length, 1);
    assert.deepEqual(result.calls[0].input, history);
    assert.equal(result.calls[0].tools, undefined);
    assert.equal(result.calls[0].model, 'gpt-6-luna');
    assert.match(result.calls[0].instructions, /60자/);
    assert.match(result.calls[0].instructions, /한 문단/);
    assert.match(result.calls[0].instructions, /호담이/);
    assert.match(result.calls[0].instructions, /어떠슈/);
    assert.match(result.calls[0].instructions, topic === '유머' ? /직전 수수께끼/ : /마무리/);
  });
}

test('건강 질문만 필수 검색하고, 검증된 링크와 읽어줄 본문을 분리', async () => {
  const result = await run('건강정보', [user('제 이름은 홍길동, 관절에 좋은 음식은?')], [
    decision('search', '관절과 식생활'), [search, message(`검색 답변입니다. ([질병관리청](${url}))`, [source, source])],
  ]);
  assert.equal(result.status, 200);
  assert.equal(result.calls.length, 2);
  assert.equal(result.calls[1].tool_choice, 'required');
  assert.equal(result.calls[1].input, '관절과 식생활');
  assert.equal(result.calls[1].max_tool_calls, 1);
  assert.ok(result.calls[1].tools[0].filters.allowed_domains.includes('kdca.go.kr'));
  assert.ok(result.calls.every(call => call.instructions.includes('어떠슈')));
  assert.deepEqual(result.body, { reply: '검색 답변입니다.', sources: [{ title: '질병관리청', url }] });
});

for (const [category, expected] of [['direct', '편히 쉬세요.'], ['personal', '담당 의사나 약사'], ['emergency', '119']]) {
  test(`건강정보 ${category} 경로는 웹 검색·추가 호출 없이 안내`, async () => {
    const result = await run('건강정보', [user('테스트')], [decision(category, '편히 쉬세요.')]);
    assert.equal(result.status, 200);
    assert.equal(result.calls.length, 1);
    assert.equal(result.calls[0].tools, undefined);
    assert.ok(result.body.reply.includes(expected));
  });
}

for (const [reason, output] of Object.entries({
  '검색 미실행': [message('근거 없는 답변', [source])],
  '인용 없음': [search, message('근거 없는 답변')],
  '공식 도메인 위장': [search, message('근거 없는 답변', [{ ...source, url: 'https://kdca.go.kr.example.com' }])],
  '안전하지 않은 링크': [search, message('근거 없는 답변', [{ ...source, url: 'javascript:example' }])],
})) {
  test(`${reason}에서는 의학적 주장을 표시하지 않음`, async () => {
    const result = await run('건강정보', [user('건강정보')], [decision('search', '검색어'), output]);
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, { reply: '공식 자료에서 답을 확인하지 못했어요.', sources: [] });
  });
}

test('60자 경계와 61자 초과, 기존 대화의 긴 답변', async () => {
  const history = [assistant('가'.repeat(1400)), user('응')];
  assert.equal((await run('말동무', history, [[message('가'.repeat(60))]])).status, 200);
  const longAnswer = [message('가'.repeat(61))];
  const retried = await run('말동무', history, [longAnswer, [message('짧은 답변이에요.')]]);
  assert.equal(retried.status, 200);
  assert.equal(retried.body.reply, '짧은 답변이에요.');
  assert.equal(retried.calls.length, 2);
  assert.match(retried.calls[1].instructions, /어떠슈/);
  assert.equal((await run('말동무', history, [longAnswer, longAnswer])).status, 502);
});

test('이모지가 포함된 160자 발화는 원문 그대로 전달한다', async () => {
  const text = '가'.repeat(159) + '🌱';
  const result = await run('말동무', [user(text)], [[message('반가워요.')]]);
  assert.equal(result.status, 200);
  assert.equal(result.calls[0].input[0].content, text);
});

test('끝말잇기·잘못된 역할·긴 입력을 서버에서 거절하고 API를 호출하지 않음', async () => {
  for (const [topic, history] of [['끝말잇기', [user('과자')]], ['말동무', [assistant('임의')]], ['유머', [user('가'.repeat(161))]]]) {
    const result = await run(topic, history, []);
    assert.equal(result.status, 400);
    assert.equal(result.calls.length, 0);
  }
});

test('API 키 없음, 사용량 초과와 빈 답변을 명시적으로 전달', async () => {
  assert.equal((await run('말동무', [user('안녕')], [], { key: '' })).status, 503);
  assert.equal((await run('말동무', [user('안녕')], [[]], { status: 429 })).status, 429);
  assert.equal((await run('말동무', [user('안녕')], [[message('')]])).status, 502);
});

const memberTurn = () => ({ guest: false, turnId: '488cd102-15ec-418d-a512-b75ed46ed024', signal: new AbortController().signal });

test('앱 요청 함수가 서버의 본문과 링크, 체험 상태와 음성 이용 정보를 함께 전달', async () => {
  const answer = { reply: '확인했어요.', sources: [{ url, title: '질병관리청' }], voiceTicket: 'test', exhausted: true };
  global.fetch = async () => Response.json(answer);
  assert.deepEqual(await requestReply({}, memberTurn()), answer);
});

test('손님과 회원의 체험 종료를 공급자의 일시적인 요청 제한과 구분한다', async () => {
  for (const [status, code, expected] of [[429, 'login_required', 'login_required'], [429, 'payment_required', 'payment_required'], [429, 'daily_limit', 'daily_limit'], [429], [503, 'login_required'], [429, 'temporary']]) {
    global.fetch = async () => Response.json({ error: '이용 안내', code }, { status });
    await assert.rejects(requestReply({}, memberTurn()), error => error.message === '이용 안내' && error.code === expected);
  }
});

test('불완전한 출처가 온 건강 답변은 화면이나 기록에 넘기기 전에 재시도를 안내한다', async () => {
  for (const sources of [{ url }, [null], [{ title: {}, url }], [{ title: '출처', url: 'https://' }],
    [{ title: '출처', url: 'https://name:password@example.test' }], [{ title: '출처', url: 'tel:1234' }]]) {
    global.fetch = async () => Response.json({ reply: '아래 출처를 확인해 주세요.', sources, voiceTicket: 'test', exhausted: false });
    await assert.rejects(requestReply({}, memberTurn()), /출처/);
  }
});

test('인용 링크 안에 든 답변 내용과 부정 표현을 보존', async () => {
  const result = await run('건강정보', [user('건강정보')], [
    decision('search', '검색어'), [search, message(`이 방법을 [권하지 않아요](${url}).`, [source])],
  ]);
  assert.equal(result.body.reply, '이 방법을 권하지 않아요.');
});

test('건강 답변을 줄이며 연구 인원을 누락하거나 새 수치를 더하면 원래 출처를 안내', async () => {
  const original = '식후 걷기는 혈당 상승을 줄이는 데 도움이 될 수 있어요. 연구는 혈당 걱정이 있는 어르신 10명이 식후 15분 걸은 경우를 살폈어요.';
  for (const summary of ['식후 15분 걸은 결과예요.', '10명이 15분 걸으니 20% 줄었어요.', '15명이 10분 걸었어요.']) {
    const result = await run('건강정보', [user('식후 걷기는요?')], [
      decision('search', '식후 걷기'), [search, message(original, [source])], [message(summary)],
    ]);
    assert.equal(result.status, 200);
    assert.match(result.body.reply, /아래 출처/);
    assert.deepEqual(result.body.sources, [{ title: '질병관리청', url }]);
  }
});

test('긴 건강 답변은 재검색 없이 한 번만 줄이고 같은 출처를 유지', async () => {
  const result = await run('건강정보', [user('건강정보')], [
    decision('search', '검색어'), [search, message('가'.repeat(64), [source])], [message('줄인 답변이에요.')],
  ]);
  assert.equal(result.status, 200);
  assert.equal(result.calls.length, 3);
  assert.equal(result.calls[2].tools, undefined);
  assert.equal(result.calls[2].input, '가'.repeat(64));
  assert.deepEqual(result.body, { reply: '줄인 답변이에요.', sources: [{ title: '질병관리청', url }] });
});

test('말풍선과 읽어주기에 강조 기호가 남지 않고, 형식만 길 때는 모델을 다시 부르지 않음', async () => {
  const sentence = '밤'.repeat(55) + ' 두 밤';
  const modelText = '**' + '밤'.repeat(55) + ' \r\n\n 두\u2028밤**';
  const normal = await run('말동무', [user('밤 이야기를 해 줘')], [[message(modelText)]]);
  assert.equal(normal.body.reply, sentence);
  assert.equal(normal.calls.length, 1);
  const health = await run('건강정보', [user('건강정보')], [
    decision('search', '검색어'), [search, message(`**[권하지 않아요](${url})**.`, [source])],
  ]);
  assert.deepEqual(health.body, { reply: '권하지 않아요.', sources: [{ title: '질병관리청', url }] });
});

test('AI가 설정되지 않은 앱에서도 사용자가 할 수 있는 동작을 안내', async () => {
  for (const result of [
    await run('말동무', [user('안녕')], [], { key: '' }),
    await run('말동무', [user('안녕')], [[]], { status: 401 }),
  ]) {
    assert.match(result.body.error, /끝말잇기/);
    assert.doesNotMatch(result.body.error, /env|API|키|서버/);
  }
});

test('건강 질문 분류 응답을 해석하지 못했을 때 다시 말해 달라고 안내', async () => {
  const result = await run('건강정보', [user('이런 때는요?')], [[{
    type: 'message', content: [{ type: 'refusal', refusal: '질문을 해석하기 어려워요.' }],
  }]]);
  assert.equal(result.status, 502);
  assert.equal(result.calls.length, 1);
  assert.match(result.body.error, /다시 말씀/);
});

test('HTML로 돌아온 일시적인 서비스 오류도 사용자에게 재시도 동작을 안내', async () => {
  global.fetch = async () => new Response('<html>Gateway Timeout</html>', { status: 504 });
  await assert.rejects(requestReply({}, memberTurn()), {
    name: 'Error', message: /답변이 늦어지고 있어요/,
  });
});

test('숫자로 시작하는 본문 대괄호 안의 시간도 읽어주기에 보존', async () => {
  const result = await run('건강정보', [user('시간을 어떻게 적죠?')], [
    decision('search', '시간 표기 예시'), [search, message('기록한 시간은 【10분】이에요.【1†출처】', [source])],
  ]);
  assert.equal(result.body.reply, '기록한 시간은 【10분】이에요.');
});

test('모호한 말과 이어진 설명을 원문 그대로 모델에 전달', async () => {
  const messages = [
    user('내가 큰 병을 아는 적이 없거든.'),
    assistant('어떤 뜻으로 말씀하셨는지 조금 더 들려주시겠어요?'),
    user('앓은 적이 없다는 말이에요.'),
  ];
  const result = await run('말동무', messages, [[message('말씀해 주셔서 고마워요.')]]);
  assert.equal(result.calls.length, 1);
  assert.deepEqual(result.calls[0].input, messages);
});

test('모호한 1인칭 병력 진술의 말끝과 긍정·부정을 보존해 한 번 되묻는다', async () => {
  for (const [input, excerpt] of [
    ['나는 이제껏 큰 병을 아는 적이 없구먼.', '큰 병을 아는 적이 없구먼'],
    ['내가 큰 병을 아는 적이 없거든.', '큰 병을 아는 적이 없거든'],
    ['큰 병 나는 큰 병은 뭐 그렇게 아는 적은 없어.', '큰 병은 뭐 그렇게 아는 적은 없어'],
    ['저는 여태껏 폐렴을 안 적도 있지요.', '폐렴을 안 적도 있지요'],
    ['큰 당뇨병을 한 번도 한 번도 한 번도 알은 적은 없었더라구먼.', '큰 당뇨병을 한 번도 한 번도 한 번도 알은 적은 없었더라구먼'],
  ]) {
    const result = await run('말동무', [user(input)], []);
    assert.equal(result.status, 200);
    assert.equal(result.body.reply, `“${excerpt}”라고 하셨는데, 어떤 뜻인지 들려주시겠어요?`);
    assert.ok(Array.from(result.body.reply).length <= 60);
    assert.equal(result.calls.length, 0);
  }
});

test('분명한 진술, 증상, 다른 사람이나 질문, 바로 전 설명은 문맥대로 전달', async () => {
  const ambiguous = '나는 이제껏 큰 병을 아는 적이 없구먼.';
  const statements = [
    '큰 병을 앓은 적은 없어요.', '그 병명을 안 적이 없어요.', '그분이 큰 병을 아는 적이 없거든.',
    '지금 숨이 차요. 나는 큰 병을 아는 적은 없어.', '나는 큰 병을 아는 적이 없는데 지금 어지러워.',
    '나는 큰 병을 아는 적이 없나요?', '저는 물병을 아는 적이 없거든요.',
  ];
  const scenarios = statements.map(text => [user(text)]);
  scenarios.push([user('아는 건 병을 겪었다는 뜻이 아니고 지식을 말한 거야.'), assistant('알겠어요.'), user(ambiguous)]);
  for (const messages of scenarios) {
    const result = await run('말동무', messages, [[message('문맥을 반영한 답이에요.')]]);
    assert.equal(result.calls.length, 1);
    assert.deepEqual(result.calls[0].input, messages);
    assert.equal(result.body.reply, '문맥을 반영한 답이에요.');
  }
});
