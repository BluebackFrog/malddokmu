// 서버 경로를 그대로 실행하고, 유료 모델 응답만 고정해 검증한다.
const { afterEach, test } = require('node:test');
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
    assert.match(result.calls[0].instructions, /호담이/);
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
  assert.equal((await run('말동무', history, [longAnswer, longAnswer])).status, 502);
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

test('앱 요청 함수가 서버의 본문과 링크를 함께 전달', async () => {
  const answer = { reply: '확인했어요.', sources: [{ url, title: '질병관리청' }] };
  global.fetch = async () => Response.json(answer);
  assert.deepEqual(await requestReply({}, new AbortController().signal), answer);
});

test('인용 링크 안에 든 답변 내용과 부정 표현을 보존', async () => {
  const result = await run('건강정보', [user('건강정보')], [
    decision('search', '검색어'), [search, message(`이 방법을 [권하지 않아요](${url}).`, [source])],
  ]);
  assert.equal(result.body.reply, '이 방법을 권하지 않아요.');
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
