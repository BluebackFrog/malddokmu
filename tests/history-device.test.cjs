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
    getItem: async key => rows.get(key) ?? null,
    setItem: async (key, value) => { rows.set(key, value); },
    removeItem: async key => { rows.delete(key); },
  };
}

test('동시에 실패한 전송은 한 번만 시도하고, 앱을 다시 열면 같은 ID로 전체 기록을 복구', async () => {
  const storage = localStorage();
  const first = record('오늘은 맑아요.');
  const second = record('공원에 갔어요.');
  const requests = [];
  let disconnect;
  const offline = openDevice(storage, async (_url, options) => {
    requests.push(options);
    await new Promise((resolve, reject) => { disconnect = reject; });
    return Response.json({ saved: true });
  });
  const firstSave = offline.saveHistory(first);
  await nextTurn();
  const secondSave = offline.saveHistory(second);
  await nextTurn();
  const finished = Promise.allSettled([firstSave, secondSave]);
  disconnect(new Error('connection dropped after sending'));
  await nextTurn();
  // 재현 전 코드에서는 첫 실패 뒤 같은 요청이 즉시 한 번 더 생긴다.
  if (requests.length > 1) disconnect(new Error('still offline'));
  assert.deepEqual((await finished).map(r => r.status), ['rejected', 'rejected']);
  assert.equal(requests.length, 1);

  const recovered = [];
  const reopened = openDevice(storage, async (_url, options) => {
    recovered.push(JSON.parse(options.body).id);
    assert.equal(options.headers.Authorization, requests[0].headers.Authorization);
    return Response.json({ saved: true });
  });
  await reopened.syncHistory();
  await reopened.syncHistory();
  assert.deepEqual(recovered.sort(), [first.id, second.id].sort());
});

test('기기 쓰기가 한 번 실패해도 다음 동기화 때 원래 기록을 보낸다', async () => {
  const storage = localStorage();
  const write = storage.setItem;
  storage.setItem = async () => { throw new Error('temporary storage error'); };
  const sent = [];
  const device = openDevice(storage, async (_url, options) => {
    sent.push(JSON.parse(options.body));
    return Response.json({ saved: true });
  });
  const item = record('오늘은 집에서 쉬었어요.');
  await assert.rejects(device.saveHistory(item));
  storage.setItem = write;
  await device.syncHistory();
  assert.deepEqual(sent, [item]);
});

test('응답을 기다리는 사이 새 기록이 생겨도 호출자들이 완료될 때 저장소를 모두 비운다', async () => {
  const sent = [];
  let reply;
  const device = openDevice(localStorage(), async (_url, options) => {
    sent.push(JSON.parse(options.body).id);
    if (sent.length === 1) await new Promise(resolve => { reply = resolve; });
    return Response.json({ saved: true });
  });
  const first = record('산책했어요.');
  const second = record('좀 쉬고 싶어요.');
  const firstSave = device.saveHistory(first);
  await nextTurn();
  const secondSave = device.saveHistory(second);
  await nextTurn();
  reply();
  await Promise.all([firstSave, secondSave]);
  assert.deepEqual(sent, [first.id, second.id]);
});

test('예전 앱의 긴 초안 한 건이 거절돼도 뒤 대화는 저장되고 원문은 기기에 남는다', async () => {
  const storage = localStorage();
  const old = record('가'.repeat(194));
  const valid = record('다시 이야기할까요?');
  const pendingPrefix = 'malddokmu.history.pending.member-a.';
  for (const row of [old, valid]) await storage.setItem(pendingPrefix + row.id, JSON.stringify(row));
  const attempts = [];
  const device = openDevice(storage, async (_url, options) => {
    const row = JSON.parse(options.body);
    attempts.push(row.id);
    return row.id === old.id
      ? Response.json({ saved: false }, { status: 400 })
      : Response.json({ saved: true });
  });
  assert.equal(await device.syncHistory(), 'retained');
  assert.deepEqual(attempts, [old.id, valid.id]);
  assert.equal(await storage.getItem(pendingPrefix + old.id), null);
  assert.deepEqual(JSON.parse(await storage.getItem('malddokmu.history.retained.member-a.' + old.id)), old);
  assert.equal(await device.syncHistory(), 'saved');
  assert.deepEqual(attempts, [old.id, valid.id]);
});

test('다른 계정으로 로그인해도 이전 계정의 미전송 기록을 가져가거나 지우지 않는다', async () => {
  const storage = localStorage();
  const first = record('회원 A의 질문');
  const deviceA = openDevice(storage, async () => { throw new Error('offline'); }, 'member-a');
  await assert.rejects(deviceA.saveHistory(first));
  const sent = [];
  const deviceB = openDevice(storage, async (_url, options) => {
    sent.push(JSON.parse(options.body).id);
    return Response.json({ saved: true });
  }, 'member-b');
  await deviceB.syncHistory();
  assert.deepEqual(sent, []);
  const second = record('회원 B의 질문');
  await deviceB.saveHistory(second);
  await deviceB.clearHistory('member-b');
  assert.deepEqual(sent, [second.id]);
  assert.ok(await storage.getItem('malddokmu.history.pending.member-a.' + first.id));
});

test('탈퇴 후 늦게 도착한 대화 취소 기록은 저장소를 다시 만들지 않는다', async () => {
  const storage = localStorage();
  const device = openDevice(storage, () => assert.fail('탈퇴 후 업로드 금지'));
  await device.clearHistory('member-a');
  await assert.rejects(device.saveHistory(record('늦은 취소 기록')), /탈퇴/);
  assert.deepEqual(await storage.getAllKeys(), []);
});
