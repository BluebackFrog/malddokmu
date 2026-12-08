const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

const script = readFileSync(require.resolve('../backend/apps-script/Code.gs'), 'utf8');
const hash = value => createHash('sha256').update(value).digest('hex');
const guest = { guestHash: hash('installation') };
const replyHash = hash('boksil/가상 답변');

function memorySheet() {
  const rows = [];
  return {
    rows, getLastRow: () => rows.length, getLastColumn: () => rows[0]?.length ?? 0,
    appendRow: cells => rows.push(cells), deleteRow: number => rows.splice(number - 1, 1),
    setFrozenRows() {}, setColumnWidths() {},
    getRange(firstRow, firstColumn, height, width) {
      const range = {
        getValues: () => rows.slice(firstRow - 1, firstRow - 1 + height).map(row => row.slice(firstColumn - 1, firstColumn - 1 + width)),
        setValues(values) {
          for (const [index, cells] of values.entries()) {
            const row = rows[firstRow - 1 + index] ??= [];
            for (const [offset, cell] of cells.entries()) row[firstColumn - 1 + offset] = cell;
          }
          return range;
        },
        createTextFinder(value) {
          return { matchEntireCell: () => ({ findNext() {
            const index = range.getValues().findIndex(cells => cells[0] === value);
            return index < 0 ? null : { getRow: () => firstRow + index };
          } }) };
        },
        setNumberFormat: () => range, setBackground: () => range, setFontColor: () => range, setFontWeight: () => range,
      };
      return range;
    },
  };
}

// 실제 doPost의 쓰기 인증·잠금을 포함해 확인한다. 시트·시간·네트워크는 모두 로컬이다.
function database(testInstall) {
  const tables = new Map();
  const book = {
    getSheetByName: name => tables.get(name),
    insertSheet(name) { const sheet = memorySheet(); tables.set(name, sheet); return sheet; },
  };
  let now = Date.UTC(2026, 0, 1), locked = false;
  const trustedWriter = 'local-test-writer';
  const props = { WRITER_SHA256: hash(trustedWriter), SPREADSHEET_ID: 'test', BETA_TEST_INSTALL_HASH: testInstall };
  const context = {
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' }, getUuid: randomUUID,
      computeDigest: (algorithm, text, encoding) => Array.from(createHash(algorithm).update(text, encoding).digest()),
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: key => props[key] }) },
    LockService: { getScriptLock: () => ({
      waitLock() { assert.equal(locked, false); locked = true; },
      releaseLock() { assert.equal(locked, true); locked = false; },
    }) },
    SpreadsheetApp: {
      openById(id) { assert.equal(id, 'test'); assert.equal(locked, true); return book; },
      flush() { assert.equal(locked, true); },
    },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: text => ({ setMimeType: () => text }) },
    Date: class extends Date { static now() { return now; } },
  };
  vm.runInNewContext(script, context);
  function call(action, owner, turnId, extra) {
    const contents = JSON.stringify({ action, writer: trustedWriter, ...owner, turnId, ...extra });
    return JSON.parse(context.doPost({ postData: { contents } }));
  }
  function login(subject, guestHash, seniorEligibility) {
    const sessionHash = hash(randomUUID());
    const result = call('auth.login', { sessionHash, guestHash }, undefined, {
      identity: { provider: 'kakao', name: '가상 회원', subject, credential: '', seniorEligibility },
      nonce: randomUUID(), expiresAt: now + 30 * 86400000,
    });
    assert.equal(result.ok, true);
    return { sessionHash };
  }
  function complete(owner, turnId = randomUUID()) {
    assert.deepEqual(call('trial.reserve', owner, turnId), { ok: true });
    const response = call('trial.finish', owner, turnId, { replyHash });
    assert.equal(response.ok, true);
    return response.exhausted;
  }
  return { call, complete, login, tables, advance: ms => { now += ms; } };
}

test('이전 회원표를 그대로 확장하고 기존 세션·사용분에 생일 당일부터 새 한도를 적용한다', () => {
  const db = database();
  const user = db.login('기존 계정', guest.guestHash);
  const members = db.tables.get('회원');
  const oldHeader = Array.from(members.rows[0]).slice(0, 8);
  const oldMember = Array.from(members.rows[1]).slice(0, 8);
  members.rows[0] = [...oldHeader];
  members.rows[1] = [...oldMember];
  const restored = db.call('auth.session', user).user;
  assert.equal(restored.freeTurnLimit, 20);
  assert.equal(restored.canRequestSeniorConsent, true);
  assert.deepEqual(members.rows[0], [...oldHeader, '시니어 체험 자격']);
  assert.deepEqual(members.rows[1], oldMember);
  for (let count = 0; count < 20; count++) db.complete(user);
  db.login('기존 계정', undefined, '2026-01-02');
  db.advance(15 * 3600000 - 1);
  assert.equal(db.call('trial.reserve', user, randomUUID()).code, 'trial_exhausted');
  db.advance(1);
  assert.equal(db.call('auth.session', user).user.freeTurnLimit, 30);
  for (let count = 20; count < 30; count++) assert.equal(db.complete(user), count === 29);
  assert.equal(db.call('trial.reserve', user, randomUUID()).code, 'trial_exhausted');
  assert.equal(db.call('auth.session', db.login('기존 계정')).user.freeTurnLimit, 30);
  assert.equal(db.call('auth.session', db.login('기존 계정', undefined, '')).user.freeTurnLimit, 20);
  assert.equal(db.call('trial.reserve', user, randomUUID()).code, 'trial_exhausted');
});

test('게스트는 날짜가 바뀌어도 성공한 대화만 누적하며 진행 중인 마지막 자리는 중복 사용하지 않는다', () => {
  const db = database();
  for (let i = 0; i < 9; i++) assert.equal(db.complete(guest), false);
  db.advance(86400000);
  const last = randomUUID();
  assert.equal(db.call('trial.reserve', guest, last).ok, true);
  assert.equal(db.call('trial.reserve', guest, randomUUID()).status, 409);
  assert.equal(db.call('trial.reserve', guest, last).status, 409);
  assert.deepEqual(db.call('trial.finish', guest, last, { replyHash }), { ok: true, exhausted: true });
  assert.equal(db.call('trial.finish', guest, last, { replyHash }).exhausted, true);
  assert.equal(db.call('trial.reserve', guest, last).status, 409);
  assert.equal(db.call('trial.cancel', guest, last).status, 409);
  assert.equal(db.call('trial.reserve', guest, randomUUID()).code, 'trial_exhausted');
  assert.deepEqual(db.call('trial.voice', guest, last, { replyHash }), { ok: true });
});

test('이미 정해진 답변은 마지막 자리를 한 번에 확정하고 음성은 한 번만 허용한다', () => {
  const db = database();
  const local = () => db.call('trial.reserve', guest, randomUUID(), { replyHash });
  for (let i = 0; i < 9; i++) assert.equal(local().exhausted, false);
  const last = randomUUID();
  assert.deepEqual(db.call('trial.reserve', guest, last, { replyHash }), { ok: true, exhausted: true });
  assert.equal(db.call('trial.reserve', guest, last, { replyHash }).status, 409);
  assert.equal(local().code, 'trial_exhausted');
  assert.equal(db.call('trial.voice', guest, last, { replyHash }).ok, true);
  assert.equal(db.call('trial.voice', guest, last, { replyHash }).status, 409);
});

test('로그인으로 진행 중인 게스트 대화도 합산하고 여러 기기·재로그인에서 같은 누적 한도를 적용한다', () => {
  const db = database(), lastGuest = randomUUID();
  for (let i = 0; i < 9; i++) db.complete(guest);
  db.call('trial.reserve', guest, lastGuest);
  const first = db.login('member', guest.guestHash);
  const next = db.login('member', guest.guestHash);
  const secondDevice = { guestHash: hash('second installation') };
  db.complete(secondDevice);
  const otherDevice = db.login('member', secondDevice.guestHash);
  assert.equal(db.call('trial.reserve', guest, randomUUID()).status, 429);
  assert.equal(db.call('trial.finish', guest, lastGuest, { replyHash }).exhausted, true);
  for (let i = 0; i < 8; i++) assert.equal(db.complete(first), false);
  assert.equal(db.complete(otherDevice), true);
  assert.equal(db.call('trial.reserve', next, randomUUID()).status, 429);
  assert.equal(db.call('trial.voice', next, lastGuest, { replyHash }).ok, true);
  assert.equal(db.call('trial.voice', guest, lastGuest, { replyHash }).status, 409);
  const otherMember = db.login('other member', guest.guestHash);
  assert.equal(db.complete(otherMember), false);
  assert.equal(db.call('trial.reserve', first, randomUUID()).status, 429);
});

test('로그인과 겹친 진행 중 대화가 실패하거나 멈추면 회원이 그 자리를 다시 사용할 수 있다', () => {
  for (const cancel of [true, false]) {
    const db = database(), user = db.login('member');
    for (let i = 0; i < 19; i++) db.complete(user);
    const pending = randomUUID();
    assert.equal(db.call('trial.reserve', guest, pending).ok, true);
    db.login('member', guest.guestHash);
    assert.equal(db.call('trial.reserve', user, randomUUID()).status, 409);
    if (cancel) {
      assert.equal(db.call('trial.cancel', guest, pending).ok, true);
      assert.equal(db.call('trial.cancel', guest, pending).ok, true);
    } else {
      db.advance(10 * 60000);
    }
    assert.equal(db.complete(user), true);
    assert.equal(db.call('trial.finish', guest, pending, { replyHash }).status, 409);
    assert.equal(db.call('trial.reserve', user, pending).status, 409);
  }
});

test('음성은 같은 주체의 최근 완료 답변에 한 번만 허용하고 이전 회원 앱은 일치하는 최신 영수증을 사용한다', () => {
  const db = database(), member = db.login('member'), stranger = db.login('stranger');
  const older = randomUUID(), newer = randomUUID();
  db.complete(member, older);
  db.advance(60000);
  db.call('trial.reserve', member, newer);
  assert.equal(db.call('trial.voice', member, newer, { replyHash }).status, 409);
  assert.equal(db.call('trial.finish', member, newer, { replyHash }).ok, true);
  assert.equal(db.call('trial.finish', member, newer, { replyHash: hash('other') }).status, 409);
  assert.equal(db.call('trial.voice', stranger, newer, { replyHash }).status, 409);
  assert.equal(db.call('trial.voice', stranger, undefined, { replyHash }).status, 409);
  assert.equal(db.call('trial.voice', member, newer, { replyHash: hash('different text') }).status, 409);
  assert.equal(db.call('trial.voice', member, undefined, { replyHash }).ok, true);
  assert.equal(db.call('trial.voice', member, newer, { replyHash }).status, 409);
  assert.equal(db.call('trial.voice', member, older, { replyHash }).ok, true);
  const expiring = randomUUID();
  db.complete(guest, expiring);
  assert.equal(db.call('trial.voice', guest, undefined, { replyHash }).status, 400);
  db.advance(15 * 60000);
  assert.equal(db.call('trial.voice', guest, expiring, { replyHash }).status, 409);
});

test('인증된 회원의 유료 서비스만 일일 한도로 제한하며 거절한 음성은 영수증을 소비하지 않는다', () => {
  const db = database(), member = db.login('member');
  const dailyLimit = 1;
  const chatId = randomUUID();
  assert.equal(db.call('trial.reserve', member, chatId, { dailyLimit }).ok, true);
  assert.equal(db.call('trial.reserve', member, chatId, { dailyLimit }).status, 409);
  assert.equal(db.call('trial.finish', member, chatId, { replyHash }).ok, true);
  assert.equal(db.call('trial.reserve', member, randomUUID(), { dailyLimit }).code, 'daily_limit');
  assert.equal(db.call('trial.voice', member, chatId, { replyHash, dailyLimit }).ok, true);
  const other = randomUUID();
  db.complete(member, other);
  assert.equal(db.call('trial.voice', member, other, { replyHash, dailyLimit }).code, 'daily_limit');
  assert.equal(db.call('trial.voice', member, other, { replyHash }).ok, true);
  db.advance(86400000);
  assert.equal(db.call('trial.reserve', member, randomUUID(), { dailyLimit }).ok, true);
  const empty = database();
  assert.equal(empty.call('trial.reserve', guest, randomUUID(), { dailyLimit }).ok, true);
  assert.equal(empty.tables.has('회원별 이용 횟수'), false);
});

test('탈퇴는 회원과 귀속된 게스트의 이용 흔적만 지운다', () => {
  const db = database();
  const guestTurn = randomUUID(), memberTurn = randomUUID();
  db.complete(guest, guestTurn);
  const member = db.login('delete', guest.guestHash);
  db.complete(member, memberTurn);
  const other = db.login('keep'), keptTurn = randomUUID();
  db.complete(other, keptTurn);
  assert.equal(db.call('auth.delete.prepare', member).ok, true);
  assert.equal(db.call('trial.reserve', member, randomUUID()).status, 401);
  assert.equal(db.call('auth.delete.finish', member).ok, true);
  const remaining = JSON.stringify([...db.tables.values()].map(sheet => sheet.rows));
  for (const value of [guest.guestHash, memberTurn, guestTurn]) assert.ok(!remaining.includes(value));
  assert.equal(db.call('trial.voice', other, keptTurn, { replyHash }).ok, true);
  assert.equal(db.call('trial.finish', guest, guestTurn, { replyHash }).status, 409);
});

test('체험 요청에도 서버 쓰기 인증을 적용하고 게스트가 회원 기능을 부를 수 없다', () => {
  const db = database(), id = randomUUID();
  assert.equal(db.call('trial.reserve', guest, id, { writer: 'wrong' }).ok, false);
  assert.equal(db.tables.size, 0);
  assert.equal(db.call('trial.reserve', { guestHash: 'raw-token' }, id).status, 401);
  assert.equal(db.call('trial.reserve', {}, id).status, 401);
  assert.equal(db.call('trial.reserve', { ...guest, sessionHash: hash('unknown') }, id).status, 400);
  assert.equal(db.call('trial.reserve', { sessionHash: hash('unknown') }, id).status, 401);
  assert.equal(db.call('trial.reserve', guest, '=not-an-id').status, 400);
  assert.equal(db.call('history.append', guest, id).status, 401);
  assert.equal(db.call('usage.reserve', guest, id).status, 401);
  const empty = { guestHash: hash('unused installation') };
  db.login('first', empty.guestHash);
  assert.equal(db.call('trial.reserve', empty, id).code, 'trial_exhausted');
});

test('기존 세션 복원은 게스트를 한 회원에게만 귀속하고 탈퇴 중이거나 만료된 회원은 연결하지 않는다', () => {
  const db = database(), first = db.login('old member'), other = db.login('different');
  const used = randomUUID();
  db.complete(guest, used);
  assert.equal(db.call('auth.session', { ...first, ...guest }).ok, true);
  assert.equal(db.call('auth.session', { ...first, ...guest }).ok, true);
  assert.equal(db.call('auth.session', { ...other, ...guest }).ok, true);
  assert.equal(db.call('trial.reserve', guest, randomUUID()).code, 'trial_exhausted');
  assert.equal(db.call('trial.voice', other, used, { replyHash }).status, 409);
  assert.equal(db.call('trial.voice', first, used, { replyHash }).ok, true);
  const fresh = { guestHash: hash('unclaimed device') };
  assert.equal(db.call('auth.session', { ...other, guestHash: 'invalid' }).status, 400);
  assert.equal(db.call('auth.delete.prepare', other).ok, true);
  assert.equal(db.call('auth.session', { ...other, ...fresh }).user.deleting, true);
  db.advance(31 * 86400000);
  assert.equal(db.call('auth.session', { ...first, ...fresh }).status, 401);
  assert.equal(db.complete(fresh), false);
});

test('등록된 베타 설치만 손님·회원에서 무제한이며 다른 기기 이용량과 영수증을 보존한다', () => {
  const db = database(guest.guestHash);
  const ordinary = { guestHash: hash('ordinary installation'), freeBeta: true };
  const tester = { ...guest, freeBeta: true };
  for (let i = 0; i < 20; i++) assert.equal(db.complete(ordinary), i === 19);
  assert.equal(db.call('trial.reserve', ordinary, randomUUID()).code, 'trial_exhausted');
  for (let i = 0; i < 55; i++) assert.equal(db.complete(tester), false);

  const phone = { ...db.login('same account', ordinary.guestHash), freeBeta: true };
  const emulator = { ...db.login('same account', guest.guestHash), freeBeta: true };
  for (let i = 0; i < 55; i++) assert.equal(db.complete(emulator), false);
  for (let i = 20; i < 50; i++) assert.equal(db.complete(phone), i === 49);
  assert.equal(db.call('trial.enter', phone, randomUUID()).state, 'exhausted');
  const ticket = randomUUID();
  assert.equal(db.call('trial.enter', emulator, ticket).state, 'reserved');
  assert.equal(db.call('trial.enter', emulator, randomUUID()).state, 'busy');
  assert.equal(db.call('trial.finish', emulator, ticket, { replyHash }).exhausted, false);
  assert.equal(db.call('trial.voice', emulator, ticket, { replyHash }).ok, true);
  assert.equal(db.call('trial.voice', emulator, ticket, { replyHash }).status, 409);
  assert.equal(db.complete(tester), false);
  assert.equal(db.call('trial.enter', { ...db.login('same account'), freeBeta: true }, randomUUID()).state, 'exhausted');
  assert.equal(db.call('auth.delete.prepare', emulator).ok, true);
  assert.equal(db.call('auth.delete.finish', emulator).ok, true);
  assert.equal(db.tables.get('체험 대화 이용').rows.length, 1);
});
