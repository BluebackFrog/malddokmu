const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { setImmediate: nextTurn } = require('node:timers/promises');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

function record(prompt) {
  return {
    id: crypto.randomUUID(), conversationId: crypto.randomUUID(), sentAt: new Date().toISOString(),
    friend: 'boksil', topic: '말동무', mode: '일반', status: '완료', prompt, reply: '반가워요.',
  };
}

// 같은 로컬 저장소로 앱을 다시 열되, 실제 기기나 운영 시트는 사용하지 않는다.
function openDevice(storage, fetch, userId = 'member-a') {
  const filename = require.resolve('../src/history/device.ts');
  const { outputText } = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  vm.runInNewContext(outputText, {
    exports, fetch, AbortController, setTimeout, clearTimeout,
    require: name => {
      if (name === '../auth/state') return {
        getSession: () => ({ user: { id: userId } }), invalidateSession: () => {},
        sessionHeaders: owner => { assert.equal(owner, userId); return { Authorization: 'Bearer test-' + userId }; },
      };
      if (name === './types') return { historyBatchLimit: 8 };
      if (name === 'expo') return { uuid: { v4: () => crypto.randomUUID() } };
      if (name === '@react-native-async-storage/async-storage') return { __esModule: true, default: storage };
      throw new Error('Unexpected dependency: ' + name);
    },
  }, { filename });
  return exports;
}

function localStorage() {
  const rows = new Map();
  return {
    getAllKeys: async () => [...rows.keys()],
    multiGet: async keys => keys.map(key => [key, rows.get(key) ?? null]),
    multiRemove: async keys => { keys.forEach(key => rows.delete(key)); },
    getItem: async key => rows.get(key) ?? null,
    setItem: async (key, value) => { rows.set(key, value); },
    removeItem: async key => { rows.delete(key); },
  };
}

test('발화 직후에는 기기에만 기록하고, 재실행 후 한 요청으로 복구한다', async () => {
  const storage = localStorage();
  const first = record('오늘은 맑아요.');
  const second = record('공원에 갔어요.');
  const offline = openDevice(storage, async () => assert.fail('로컬 저장 중 네트워크 금지'));
  await Promise.all([offline.saveHistory(first), offline.saveHistory(second)]);
  assert.equal((await storage.getAllKeys()).length, 2);

  const sent = [];
  const reopened = openDevice(storage, async (_url, options) => {
    const { records } = JSON.parse(options.body);
    assert.equal(options.headers.Authorization, 'Bearer test-member-a');
    sent.push(records);
    return Response.json({ saved: true, outcomes: records.map(() => 'saved') });
  });
  await reopened.syncHistory();
  await reopened.syncHistory();
  assert.deepEqual(sent, [[first, second]]);
  assert.deepEqual(await storage.getAllKeys(), []);
});

test('응답을 잃어도 보낸 원래 ID로 재시도하고 미전송 묶음을 보존한다', async () => {
  const storage = localStorage();
  const items = Array.from({ length: 10 }, (_, i) => record('질문 ' + i));
  const attempts = [];
  let release;
  const device = openDevice(storage, async (_url, options) => {
    const { records } = JSON.parse(options.body);
    attempts.push(records.map(row => row.id));
    if (attempts.length === 1) await new Promise((resolve, reject) => { release = reject; });
    return Response.json({ saved: true, outcomes: records.map(() => 'saved') });
  });
  for (const item of items) await device.saveHistory(item);
  const first = device.syncHistory();
  const simultaneous = device.syncHistory();
  assert.equal(first, simultaneous);
  await nextTurn();
  release(new Error('연결 끊김'));
  await assert.rejects(first);
  assert.equal((await storage.getAllKeys()).length, 10);
  assert.equal((await device.syncHistory()).more, true);
  assert.equal((await device.syncHistory()).more, false);
  assert.deepEqual(attempts, [items.slice(0, 8), items.slice(0, 8), items.slice(8)].map(rows => rows.map(row => row.id)));
});

test('구버전 API는 첫 건만 확인하며, 거절된 원문은 기기에 보관한다', async () => {
  const storage = localStorage();
  const old = record('가'.repeat(194));
  const first = record('첫째');
  const second = record('둘째');
  const prefix = 'malddokmu.history.pending.member-a.';
  for (const row of [old, first, second]) await storage.setItem(prefix + row.id, JSON.stringify(row));
  const attempts = [];
  const device = openDevice(storage, async (_url, options) => {
    const row = JSON.parse(options.body);
    attempts.push(row.id);
    if (row.id === old.id) return Response.json({ saved: false }, { status: 400 });
    return Response.json({ saved: true });
  });
  const rejected = await device.syncHistory();
  assert.equal(rejected.more, true);
  assert.equal(rejected.retained, true);
  assert.deepEqual(JSON.parse(await storage.getItem('malddokmu.history.retained.member-a.' + old.id)), old);
  assert.equal((await device.syncHistory()).more, true);
  assert.equal((await device.syncHistory()).more, false);
  assert.deepEqual(attempts, [old.id, first.id, second.id]);
});

test('기기 쓰기가 한 번 실패해도 다음 동기화 때 원래 기록을 보낸다', async () => {
  const storage = localStorage();
  const write = storage.setItem;
  storage.setItem = async () => { throw new Error('temporary storage error'); };
  const sent = [];
  const device = openDevice(storage, async (_url, options) => {
    sent.push(...JSON.parse(options.body).records);
    return Response.json({ saved: true });
  });
  const item = record('오늘은 집에서 쉬었어요.');
  await assert.rejects(device.saveHistory(item));
  assert.equal(device.hasUnwrittenHistory(), true);
  storage.setItem = write;
  await device.syncHistory();
  assert.equal(device.hasUnwrittenHistory(), false);
  assert.deepEqual(sent, [item]);
});

test('계정을 바꾸거나 탈퇴해도 다른 계정의 대기 기록을 보내거나 지우지 않는다', async () => {
  const storage = localStorage();
  const first = record('회원 A의 질문');
  const deviceA = openDevice(storage, async () => assert.fail('전송 금지'), 'member-a');
  await deviceA.saveHistory(first);
  const sent = [];
  const deviceB = openDevice(storage, async (_url, options) => {
    sent.push(JSON.parse(options.body).id);
    return Response.json({ saved: true });
  }, 'member-b');
  await deviceB.syncHistory();
  const second = record('회원 B의 질문');
  await deviceB.saveHistory(second);
  await deviceB.syncHistory();
  await deviceB.clearHistory('member-b');
  await assert.rejects(deviceB.saveHistory(record('늦은 취소')), /탈퇴/);
  assert.deepEqual(sent, [second.id]);
  assert.deepEqual(await storage.getAllKeys(), ['malddokmu.history.pending.member-a.' + first.id]);
});
