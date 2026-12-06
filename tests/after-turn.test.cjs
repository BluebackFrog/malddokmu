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
const { answerThenReview, claimReplyVoice } = require('../src/server/afterTurn.ts');
const database = require('../src/server/sheets.ts');
const { readState } = require('../src/server/turnStore.ts');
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
    if (action === 'trial.reserve') {
      if (row) throw new database.ApiError(409, '중복');
      if (count() >= limit) throw new database.ApiError(429, '로그인', 'login_required');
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
});
