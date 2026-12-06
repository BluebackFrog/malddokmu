const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

const archiveKey = 'malddokmu.conversations.v2';
const legacyKey = 'malddokmu.conversations.v1';
const preferred = 'malddokmu.preferredFriend';

function moduleFrom(path, dependencies = {}) {
  const filename = require.resolve(path);
  const { outputText } = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  runInNewContext(outputText, { exports, require(name) {
    if (!Object.hasOwn(dependencies, name)) throw new Error('Unexpected dependency: ' + name);
    return dependencies[name];
  } }, { filename });
  return exports;
}

const health = moduleFrom('../src/healthEducation.ts');
const profiles = moduleFrom('../src/companionProfiles.ts');
function open(rows) {
  const storage = { removeItem: async key => { rows.delete(key); }, getItem: async key => rows.get(key) ?? null, setItem: async (key, value) => { rows.set(key, value); } };
  return moduleFrom('../src/conversationStorage.ts', {
    '@react-native-async-storage/async-storage': { __esModule: true, default: storage },
    './replyText': moduleFrom('../src/replyText.ts'), './companionProfiles': profiles, './healthEducation': health,
  });
}

function exchange(id, reply = `답변 ${id}`) {
  return { id: String(id), sent: `질문 ${id}`, reply };
}

test('처음에는 복실이를 만나고, 이미 고른 호담이는 다시 열어도 유지한다', async () => {
  const storage = open(new Map());
  for (const user of [undefined, storage.webGuestId, 'new-member']) {
    assert.equal((await storage.loadConversation(user)).friend, 'boksil');
    await storage.savePreferredFriend('hodam', user);
    assert.equal((await storage.loadConversation(user)).friend, 'hodam');
  }
  assert.equal((await open(new Map([[preferred, 'hodam']])).loadConversation()).friend, 'hodam');
});

test('선택한 친구와 실제 문답만 복원하고, 새 앱에서 시작한 뒤에도 v1의 건강 출처를 유지한다', async () => {
  const rows = new Map([[preferred, 'boksoon']]);
  const storage = open(rows);
  assert.equal((await storage.loadConversation()).friend, 'boksoon');
  const fact = health.healthFact('손은 언제 씻으면 좋아요?', '');
  const chats = { 'deoksu/건강정보': {
    turn: { topic: '건강정보', text: '진행 중이던 화면' }, source: 'device',
    exchanges: [{ sent: '손을 언제 씻어요?', reply: fact.text.replace('. ', '.\n'), useAsContext: false },
      { sent: '물을 왜 마시죠?', reply: '답변', useAsContext: false, healthSource: 'water' },
      { sent: '그다음에는요?', reply: fact.text + '!', useAsContext: false }],
  } };
  const legacy = JSON.stringify({ friend: 'deoksu', topics: { deoksu: '건강정보' }, chats });
  rows.set(legacyKey, legacy);
  const migrated = await storage.loadConversation();
  assert.deepEqual(Object.keys(migrated).sort(), ['chats', 'friend']);
  assert.equal(migrated.friend, 'deoksu');
  const entries = migrated.chats['deoksu/건강정보'];
  assert.equal(entries.length, 3);
  assert.equal(entries[0].healthSource, fact.healthSource);
  assert.equal(entries[0].reply, fact.text);
  assert.equal(entries[1].healthSource, 'water');
  assert.equal(entries[2].healthSource, undefined);
  await storage.savePreferredFriend('boksil');
  const reopened = await open(rows).loadConversation();
  assert.equal(reopened.friend, 'boksil');
  assert.equal(reopened.chats['deoksu/건강정보'][0].id, entries[0].id);
  assert.equal(rows.get(legacyKey), legacy);
});

test('예전 대화의 캐릭터 답변만 한 문단으로 읽고 사용자가 친 엔터는 보존한다', async () => {
  const sent = '안녕하세요.\n또 만났네요.';
  const saved = { id: 'old', sent, reply: '반가워유.\r\n\n 오늘은\u2028어떠슈?' };
  const rows = new Map([[archiveKey, JSON.stringify({ friend: 'hodam', chats: { 'hodam/말동무': [saved] } })]]);
  const archive = await open(rows).loadConversation();
  const [entry] = archive.chats['hodam/말동무'];
  assert.equal(entry.reply, '반가워유. 오늘은 어떠슈?');
  assert.equal(entry.sent, sent);
});

test('동시 저장, 같은 기록 갱신, 친구 변경은 순서대로 적용하고 친구·주제마다 최근 30개만 보존한다', async () => {
  const rows = new Map();
  const storage = open(rows);
  const tasks = Array.from({ length: 31 }, (_, index) => storage.saveExchange('hodam', '말동무', exchange(index)));
  const sources = [{ title: '질병관리청', url: 'https://kdca.go.kr/' }];
  tasks.push(storage.savePreferredFriend('boksil'), storage.saveExchange('hodam', '건강정보', { ...exchange('cloud'), sources }),
    storage.saveExchange('boksil', '말동무', exchange(30)), storage.saveExchange('hodam', '말동무', exchange(30, '바뀐 답변')));
  const afterWrites = storage.loadConversation();
  await Promise.all(tasks);
  const archive = await afterWrites;
  assert.equal(archive.friend, 'boksil');
  assert.equal(archive.chats['hodam/말동무'].length, 30);
  assert.equal(archive.chats['hodam/말동무'][0].id, '1');
  assert.equal(archive.chats['hodam/말동무'][29].reply, '바뀐 답변');
  assert.equal(archive.chats['boksil/말동무'][0].reply, '답변 30');
  assert.deepEqual(JSON.parse(JSON.stringify(archive.chats['hodam/건강정보'][0].sources)), sources);
  assert.deepEqual(JSON.stringify(await open(rows).loadConversation()), JSON.stringify(archive));
});

test('회원별 기록과 로그인 전 기록을 섞지 않고 선택한 회원만 지운다', async () => {
  const rows = new Map();
  const storage = open(rows);
  await storage.saveExchange('boksil', '말동무', exchange('legacy'));
  await storage.saveExchange('hodam', '말동무', exchange('a'), 'member-a');
  await storage.saveExchange('boksoon', '말동무', exchange('b'), 'member-b');
  assert.equal(Object.keys((await storage.loadConversation('member-a')).chats).length, 1);
  assert.equal((await storage.loadConversation('member-a')).chats['hodam/말동무'][0].id, 'a');
  assert.equal(Object.keys((await storage.loadConversation('member-c')).chats).length, 0);
  await storage.clearConversation('member-a');
  assert.equal(Object.keys((await storage.loadConversation('member-a')).chats).length, 0);
  assert.equal((await storage.loadConversation('member-b')).chats['boksoon/말동무'][0].id, 'b');
  assert.equal((await storage.loadConversation()).chats['boksil/말동무'][0].id, 'legacy');
});

test('깨진 기기 기록은 읽기·추가·친구 변경으로 덮어쓰지 않으며 수정된 뒤에는 다시 저장할 수 있다', async () => {
  for (const [key, broken] of [[legacyKey, '{"friend":"boksoon","topics":{},"chats":{}}'], [archiveKey, 'bad-json'],
    [archiveKey, JSON.stringify({ friend: 'boksil', chats: { 'boksil/건강정보': [{ ...exchange(1), sources: [{}] }] } })]]) {
    const rows = new Map([[key, broken]]);
    const storage = open(rows);
    await assert.rejects(storage.loadConversation());
    await assert.rejects(storage.saveExchange('boksil', '말동무', exchange(1)));
    await assert.rejects(storage.savePreferredFriend('boksil'));
    assert.deepEqual([...rows], [[key, broken]]);
    rows.delete(key);
    const saved = await storage.saveExchange('boksil', '말동무', exchange(2));
    assert.equal(saved.chats['boksil/말동무'][0].id, '2');
  }
});

test('음소거는 같은 회원의 다음 세션에 복원되고 친구·기능과 관계없이 유지된다', async () => {
  const rows = new Map();
  const storage = open(rows);
  await Promise.all([storage.saveSpeechMuted(true, 'a'), storage.savePreferredFriend('dodam', 'a'),
    storage.saveExchange('dodam', '끝말잇기', exchange(1), 'a')]);
  assert.equal((await open(rows).loadConversation('a')).speechMuted, true);
  assert.equal((await storage.loadConversation('b')).speechMuted, undefined);
  await storage.saveSpeechMuted(false, 'a');
  assert.equal(Boolean((await storage.loadConversation('a')).speechMuted), false);
});

test('음량과 자동 읽기는 함께 저장되고 기존 기록 및 다른 회원의 설정을 보존한다', async () => {
  const rows = new Map();
  const storage = open(rows);
  await storage.saveSpeechMuted(true, 'a');
  assert.equal((await storage.loadConversation('a')).speechVolume, undefined);
  await Promise.all([
    storage.saveVoiceSettings(false, 0, 'a'),
    storage.saveExchange('hodam', '말동무', exchange('기록'), 'a'),
    storage.saveVoiceSettings(true, 0.4, 'b'),
  ]);
  const saved = await open(rows).loadConversation('a');
  assert.equal(saved.speechVolume, 0);
  assert.equal(saved.speechMuted, true);
  assert.equal(saved.chats['hodam/말동무'][0].id, '기록');
  await assert.rejects(storage.saveVoiceSettings(true, NaN, 'a'));
  assert.equal((await storage.loadConversation('a')).speechVolume, 0);
  await storage.clearConversation('a');
  assert.equal((await storage.loadConversation('a')).speechVolume, undefined);
  assert.equal((await storage.loadConversation('b')).speechVolume, 0.4);
});

test('두 설정을 연속으로 바꿔도 최신 선택을 저장하고, 오래된 성공이 최신 저장 오류를 지우지 않는다', async () => {
  const saves = [];
  const slots = [];
  let cursor = 0;
  function useRef(current) {
    return slots[cursor++] ??= { current };
  }
  const { useVoiceSettings } = moduleFrom('../src/useVoiceSettings.ts', {
    react: { useRef, useState(initial) {
      const slot = useRef(initial);
      return [slot.current, value => { slot.current = value; }];
    } },
    './conversationStorage': { saveVoiceSettings: (...args) => new Promise((resolve, reject) => saves.push({ args, resolve, reject })) },
  });
  function render() {
    cursor = 0;
    return useVoiceSettings('a', { speechMuted: true, speechVolume: 0.3 }, false);
  }
  const original = render();
  assert.equal(original.autoRead, false);
  assert.equal(original.volume, 0.3);
  original.setAutoRead(true);
  original.setVolume(0.5);
  assert.deepEqual(saves.map(save => save.args), [[true, 0.3, 'a'], [true, 0.5, 'a']]);
  saves[1].reject(new Error('저장 실패'));
  saves[0].resolve();
  await Promise.resolve();
  assert.match(render().error, /저장하지 못했어요/);
  assert.equal(render().volume, 0.5);
});

test('확정된 음성 입력은 답변 전에도 남고 주제가 바뀌거나 다시 보내도 하나의 문답으로 남는다', async () => {
  const rows = new Map();
  const storage = open(rows);
  const input = exchange('voice', '');
  await storage.saveExchange('hodam', '말동무', input, 'member');
  const waiting = await open(rows).loadConversation('member');
  assert.equal(waiting.chats['hodam/말동무'][0].sent, input.sent);
  await storage.saveExchange('hodam', '말동무', input, 'member');
  await storage.saveExchange('hodam', '끝말잇기', { ...input, reply: '사과' }, 'member', '말동무');
  const archive = await open(rows).loadConversation('member');
  assert.equal(archive.chats['hodam/말동무'].length, 0);
  assert.equal(archive.chats['hodam/끝말잇기'].length, 1);
  assert.equal(archive.chats['hodam/끝말잇기'][0].reply, '사과');
});
