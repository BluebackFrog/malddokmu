const assert = require('node:assert/strict');
const { randomUUID, createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const ts = require('typescript');
require.extensions['.ts'] = (module, file) => {
  const compiled = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  module._compile(compiled.outputText, file);
};
const { answerThenReview, claimReplyVoice, prepareGuestQuota } = require('../src/server/afterTurn.ts');
const database = require('../src/server/sheets.ts');
const { readState, updateState } = require('../src/server/turnStore.ts');
const digest = text => createHash('sha256').update(text).digest('hex');
const owner = () => ({ guestHash: digest(randomUUID()) });

function room(t, limit = 10, { legacy = false, member = false } = {}) {
  const guest = member ? { sessionHash: digest(randomUUID()) } : owner();
  const memberId = randomUUID();
  const calls = [], records = new Map(), tasks = [];
  let failRecord = false, generated = 0;
  t.mock.method(database, 'sheets', async (action, body) => {
    calls.push(action);
    if (action === 'auth.session' && member) return { user: { id: memberId } };
    const row = records.get(body.turnId);
    if (failRecord && body.replyHash) throw Error('sheet unavailable');
    const count = () => [...records.values()].filter(value => value !== 'pending').length;
    if (action === 'trial.enter') {
      if (row || [...records.values()].includes('pending')) return { memberId, state: 'busy' };
      if (count() >= limit) return { memberId, state: 'exhausted' };
      records.set(body.turnId, 'pending');
      return { memberId, state: 'reserved' };
    }
    if (action === 'trial.reserve') {
      if (row) throw new database.ApiError(409, '중복');
      if (count() >= limit) throw new database.ApiError(429, '이용 한도', member ? 'payment_required' : 'login_required');
      if (legacy || !body.replyHash) {
        records.set(body.turnId, 'pending');
        return { ok: true };
      }
      records.set(body.turnId, body.replyHash);
      return { exhausted: count() >= limit };
    }
    if (action === 'trial.finish' && row) {
      assert.ok(row === 'pending' || row === body.replyHash);
      records.set(body.turnId, body.replyHash);
      return { exhausted: count() >= limit };
    }
    if (action === 'trial.cancel') { records.delete(body.turnId); return {}; }
    throw Error(action);
  });
  function send(id = randomUUID(), answer = async () => { generated++; return { reply: '반가워요!' }; }) {
    return answerThenReview(guest, id, digest, answer, new AbortController().signal, undefined, work => tasks.push(work));
  }
  return { guest, calls, records, tasks, send, fail(value) { failRecord = value; }, generated: () => generated };
}

test('마지막 답변과 음성을 시트 확정 전에 제공하고 다음 요청만 차단한다', async t => {
  const r = room(t, 2);
  const first = await r.send();
  assert.equal(first.reply, '반가워요!');
  assert.deepEqual(r.calls, ['trial.reserve']);
  await r.tasks.shift()();
  const id = randomUUID();
  const last = await r.send(id);
  assert.equal(last.exhausted, false);
  assert.deepEqual(r.calls, ['trial.reserve', 'trial.finish']);
  await assert.rejects(claimReplyVoice(r.guest, id, digest('다른 답변')), { status: 409 });
  await assert.rejects(claimReplyVoice(owner(), id, digest(last.reply)), { status: 409 });
  const plays = await Promise.allSettled([1, 2].map(() => claimReplyVoice(r.guest, id, digest(last.reply))));
  assert.equal(plays.filter(play => play.status === 'fulfilled').length, 1);
  assert.deepEqual(r.calls, ['trial.reserve', 'trial.finish']);
  // 백그라운드 작업이 아직 시작되지 않았더라도 다음 요청에서 먼저 직전 기록을 복원한다.
  await assert.rejects(r.send(), { code: 'login_required' });
  await r.tasks.shift()();
  assert.equal(r.generated(), 2);
  assert.equal(r.records.size, 2);
});

test('시트 장애 후 같은 완료 건을 다시 대조하고 모델 실패는 세지 않는다', async t => {
  const r = room(t);
  await assert.rejects(r.send(undefined, async () => { throw Error('model'); }), /model/);
  assert.equal(r.records.size, 0);
  const first = await r.send();
  r.fail(true);
  await r.tasks.shift()();
  await assert.rejects(r.send(), /sheet unavailable/);
  assert.equal(first.reply, '반가워요!');
  r.fail(false);
  await r.send();
  await r.tasks.shift()();
  assert.equal(r.generated(), 2);
  assert.equal(r.records.size, 2);
  assert.ok((await readState('guest-' + r.guest.guestHash)).value.last.recorded);
});

test('같은 기기에서 보내기가 겹쳐도 진행 중의 답변을 한 번만 생성한다', async t => {
  const r = room(t);
  let started, resume;
  const waiting = new Promise(resolve => { started = resolve; });
  const first = r.send(undefined, async () => { started(); await new Promise(resolve => { resume = resolve; }); return { reply: '안녕' }; });
  await waiting;
  await assert.rejects(r.send(), { status: 409 });
  resume();
  await first;
  await r.tasks.shift()();
  assert.equal(r.records.size, 1);
});

test('예약만 지원하는 시트에서도 회원의 마지막 응답까지 확정하고 다음 전송에서 이용권을 안내한다', async t => {
  const r = room(t, 30, { legacy: true, member: true });
  for (let i = 0; i < 30; i++) {
    const reply = await r.send();
    assert.equal(reply.exhausted, false);
    await r.tasks.shift()();
  }
  await assert.rejects(r.send(), { code: 'payment_required' });
  assert.equal(r.generated(), 30);
  assert.equal(r.records.size, 30);
  assert.equal(r.calls.filter(action => action === 'trial.finish').length, 30);
  assert.equal(r.calls.filter(action => action === 'trial.enter').length, 31);
  assert.equal(r.calls.includes('auth.session'), false);
});

test('회원의 마지막 완료 기록이 밀려도 다음 대화만 차단하고 마지막 음성은 즉시 한 번 허용한다', async t => {
  const r = room(t, 1, { member: true });
  const id = randomUUID();
  const last = await r.send(id);
  assert.deepEqual(r.calls, ['trial.enter']);
  await assert.rejects(r.send(), { code: 'payment_required' });
  await claimReplyVoice(r.guest, id, digest(last.reply));
  await assert.rejects(claimReplyVoice(r.guest, id, digest(last.reply)), { status: 409 });
  await r.tasks.shift()();
  assert.equal(r.generated(), 1);
});

test('입장할 때 준비한 손님은 첫 답변 전에 시트를 기다리지 않고, 마지막 답변은 한 번만 받는다', async t => {
  const r = room(t, 2);
  const key = 'guest-' + r.guest.guestHash;
  await prepareGuestQuota(r.guest.guestHash, true);
  await r.send();
  assert.deepEqual(r.calls, []);
  await r.tasks.shift()();
  await updateState(key, current => ({ ...current, checkedAt: 1 }));
  await prepareGuestQuota(r.guest.guestHash, false);
  assert.deepEqual(r.calls, ['trial.reserve', 'trial.finish']);
  await r.send();
  assert.deepEqual(r.calls, ['trial.reserve', 'trial.finish']);
  await r.tasks.shift()();
  await assert.rejects(r.send(), { code: 'login_required' });
});

test('기존 손님에게 최근 기록이 없으면 첫 대화의 이용 확인을 유지한다', async t => {
  const r = room(t, 0);
  await prepareGuestQuota(r.guest.guestHash, false);
  await assert.rejects(r.send(), { code: 'login_required' });
  assert.equal(r.generated(), 0);
});

// 서로 다른 Netlify 실행 인스턴스는 메모리의 Promise를 공유하지 않는다.
test('바로 이어 말하면 다른 서버도 직전 이용 기록을 한 번만 확정한다', async t => {
  const workerPath = require.resolve('../src/server/afterTurn.ts');
  const firstModule = require.cache[workerPath];
  delete require.cache[workerPath];
  const secondWorker = require(workerPath);
  require.cache[workerPath] = firstModule;

  const r = room(t);
  await prepareGuestQuota(r.guest.guestHash, true);
  const originalSheets = database.sheets;
  let queued = Promise.resolve();
  const receipts = [];
  t.mock.method(database, 'sheets', (action, body) => {
    if (body.replyHash) receipts.push(action);
    // 운영 시트처럼 쓰기를 한 건씩 처리한다.
    const request = queued.then(async () => {
      await new Promise(resolve => setTimeout(resolve, 150));
      return originalSheets(action, body);
    });
    queued = request.catch(() => {});
    return request;
  });
  const firstId = randomUUID();
  const first = await r.send(firstId);
  const recording = r.tasks.shift()();
  const tasks = [];
  const next = secondWorker.answerThenReview(r.guest, randomUUID(), digest, async () => ({ reply: '두 번째 답변' }),
    new AbortController().signal, undefined, work => tasks.push(work));
  await claimReplyVoice(r.guest, firstId, digest(first.reply));
  const [, answer] = await Promise.all([recording, next]);
  assert.equal(answer.reply, '두 번째 답변');
  assert.deepEqual(receipts, ['trial.reserve']);
  await tasks[0]();
  assert.equal(r.records.size, 2);
});

test('기록을 맡은 서버가 중단되면 만료된 영수증을 이어받고 마지막 무료 대화는 지킨다', async t => {
  const r = room(t, 1);
  await prepareGuestQuota(r.guest.guestHash, true);
  await r.send();
  await updateState('guest-' + r.guest.guestHash, state => ({
    ...state, last: { ...state.last, recording: { token: 'stopped-worker', until: Date.now() - 1 } },
  }));
  await assert.rejects(r.send(), { code: 'login_required' });
  await r.tasks.shift()();
  assert.deepEqual(r.calls, ['trial.reserve']);
  assert.equal(r.generated(), 1);
});

test('회원 예약 검사와 상태 읽기 사이에 직전 기록이 끝나도 바로 다음 대화를 받는다', async t => {
  const r = room(t, 2, { member: true });
  await r.send();
  const original = database.sheets;
  let finished = false;
  t.mock.method(database, 'sheets', async (action, body) => {
    const result = await original(action, body);
    if (action === 'trial.enter' && !finished) {
      assert.equal(result.state, 'busy');
      finished = true;
      await r.tasks.shift()();
    }
    return result;
  });
  await r.send();
  await r.tasks.shift()();
  await assert.rejects(r.send(), { code: 'payment_required' });
  assert.equal(r.generated(), 2);
});
