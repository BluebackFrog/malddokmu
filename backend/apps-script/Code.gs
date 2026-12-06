// 편집기에서 최초 1회 실행한다. 같은 파일에서 다시 실행해도 가상 대화가 중복되지 않는다.
const HEADERS = ['기록 ID', '사용자 ID', '대화 ID', '보낸 시각 (UTC)', '캐릭터', '주제', '입력 유형', '상태', '사용자 메시지', '말똑무 답변'];
const LIVE = '대화 기록';
const DEMO = '가상 대화 예시';

function setupDatabase() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  if (!book) throw new Error('연결된 시트에서 편집기를 열어 실행하세요.');
  const props = PropertiesService.getScriptProperties();
  props.setProperty('SPREADSHEET_ID', book.getId());
  const rows = [
    ['demo-01', '가상 사용자 1', '산책-1', '2026-12-01T00:10:00.000Z', '복실이', '말동무', '일반', '완료', '오늘 하천길을 걸었어.', '물가에 뭐가 보였어요?'],
    ['demo-02', '가상 사용자 1', '산책-1', '2026-12-01T00:11:00.000Z', '복실이', '말동무', '일반', '완료', '오리가 세 마리나 있더라고.', '셋이 나란히 헤엄쳤나요?'],
    ['demo-03', '가상 사용자 2', '웃음-1', '2026-12-01T01:00:00.000Z', '호담이', '유머', '일반', '완료', '쉬운 수수께끼 하나 내줘.', '왕이 넘어지면 뭐게유?'],
    ['demo-04', '가상 사용자 2', '웃음-1', '2026-12-01T01:01:00.000Z', '호담이', '유머', '일반', '완료', '뭔데?', '킹콩이유. 왕이 쿵 했잖유.'],
    ['demo-05', '가상 사용자 3', '놀이-1', '2026-12-01T05:00:00.000Z', '도담이', '끝말잇기', '일반', '완료', '과자', '저는 자두! 두로 이어 주세요.'],
    ['demo-06', '가상 사용자 3', '건강-2', '2026-12-01T05:12:00.000Z', '복순 할머니', '건강정보', '일반', '오류', '관절에 좋은 음식이 있을까?', ''],
  ];
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    initializeTab(book, LIVE);
    authTabs(book);
    const demo = initializeTab(book, DEMO);
    rows.forEach(row => storeRow(demo, row));
    SpreadsheetApp.flush();
  } finally { lock.releaseLock(); }
}

function initializeTab(book, name, headers = HEADERS) {
  const sheet = book.getSheetByName(name) || book.insertSheet(name);
  if (!sheet.getLastRow()) {
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, headers.length).setBackground('#254e49').setFontColor('#ffffff').setFontWeight('bold');
    sheet.setColumnWidths(9, 2, 280);
  }
  const actual = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
  if (!headers.every((h, i) => actual[i] === h)) throw new Error('열 제목을 확인하세요.');
  return sheet;
}

function storeRow(sheet, row) {
  const count = sheet.getLastRow() - 1;
  if (count && sheet.getRange(2, 1, count, 1).createTextFinder(row[0]).matchEntireCell(true).findNext()) return;
  // 수식처럼 보이는 대화도 사용자가 입력한 문자열 그대로 표시한다.
  const text = row.map(s => /^[\s]*[=+@'-]/.test(s) ? "'" + s : s);
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, row.length).setNumberFormat('@').setValues([text]);
}

function doPost(e) {
  let result;
  try {
    const input = JSON.parse(e.postData.contents);
    const props = PropertiesService.getScriptProperties();
    if (typeof input.writer !== 'string' || input.writer.length > 512) throw new Error('인증 형식 오류');
    const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, input.writer, Utilities.Charset.UTF_8)
      .map(b => ('0' + ((b + 256) % 256).toString(16)).slice(-2)).join('');
    if (digest !== props.getProperty('WRITER_SHA256')) throw new Error('서버 인증 실패');
    const lock = LockService.getScriptLock();
    lock.waitLock(8000);
    try {
      const book = SpreadsheetApp.openById(props.getProperty('SPREADSHEET_ID'));
      if (input.action) result = memberAction(book, input);
      else {
        // 이전 서버의 기록 형식을 유지한다. 이 경로도 서버 전용 쓰기 키를 요구한다.
        const row = input.row;
        if (!Array.isArray(row) || row.length !== HEADERS.length || !row.every(s => typeof s === 'string' && s.length <= 1400)) throw new Error('요청 형식 오류');
        storeRow(initializeTab(book, LIVE), row);
        result = { saved: true };
      }
      SpreadsheetApp.flush();
    } finally { lock.releaseLock(); }
  } catch (error) {
    result = { ok: false, saved: false, status: error.status || 502 };
    if (error.code) result.code = error.code;
  }
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

const MEMBERS = '회원';
const SESSIONS = '로그인 세션';
const LOGINS = '사용한 로그인 요청';
const MEMBER_HEADERS = ['회원 ID', '로그인 제공자', '제공자 회원번호', '표시 이름', '연결 해제 정보 (암호화)', '가입 시각', '최근 로그인', '상태'];
const SESSION_HEADERS = ['토큰 해시', '회원 ID', '만료 시각'];
const LOGIN_HEADERS = ['요청 ID', '사용 시각'];
const USAGE = '회원별 이용 횟수';
const USAGE_HEADERS = ['회원 ID', '날짜 (한국)', 'AI 대화', '캐릭터 음성'];

function authTabs(book) {
  return {
    members: initializeTab(book, MEMBERS, MEMBER_HEADERS),
    sessions: initializeTab(book, SESSIONS, SESSION_HEADERS),
    logins: initializeTab(book, LOGINS, LOGIN_HEADERS),
  };
}

function tableRows(sheet) {
  const last = sheet.getLastRow();
  if (last < 2) return [];
  return sheet.getRange(2, 1, last - 1, sheet.getLastColumn()).getValues();
}

function textRow(sheet, number, row) {
  const text = row.map(value => /^[\s]*[=+@'-]/.test(String(value)) ? "'" + value : String(value));
  sheet.getRange(number, 1, 1, text.length).setNumberFormat('@').setValues([text]);
}

function databaseError(status, code) {
  const error = new Error('회원 요청 실패');
  error.status = status;
  if (code) error.code = code;
  throw error;
}

function publicMember(row) {
  return { id: row[0], provider: row[1], name: row[3], deleting: row[7] === 'deleting' };
}

function authenticatedMember(tabs, sessionHash, allowDeleting) {
  if (typeof sessionHash !== 'string' || !/^[a-f0-9]{64}$/.test(sessionHash)) databaseError(401);
  const session = tableRows(tabs.sessions).find(row => row[0] === sessionHash && Number(row[2]) > Date.now());
  if (!session) databaseError(401);
  const members = tableRows(tabs.members);
  const index = members.findIndex(row => row[0] === session[1]);
  if (index < 0) databaseError(401);
  const member = members[index];
  if (member[7] !== 'active' && !(allowDeleting && member[7] === 'deleting')) databaseError(401);
  return { member, number: index + 2 };
}

function removeRows(sheet, predicate) {
  const rows = tableRows(sheet);
  for (let index = rows.length - 1; index >= 0; index--) {
    if (predicate(rows[index])) sheet.deleteRow(index + 2);
  }
}

// doPost의 스크립트 잠금 안에서 인증된 회원의 마지막 이용 날짜 한 행만 유지한다.
function reserveUsage(book, memberId, service, limit) {
  if (!['chat', 'tts'].includes(service) || !Number.isSafeInteger(limit) || limit < 1) databaseError(400);
  const sheet = initializeTab(book, USAGE, USAGE_HEADERS);
  const last = sheet.getLastRow();
  const match = last > 1 && sheet.getRange(2, 1, last - 1, 1).createTextFinder(memberId).matchEntireCell(true).findNext();
  const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const number = match ? match.getRow() : last + 1;
  const previous = match && sheet.getRange(number, 1, 1, USAGE_HEADERS.length).getValues()[0];
  const row = previous && previous[1] === today ? previous : [memberId, today, 0, 0];
  const column = service === 'chat' ? 2 : 3;
  const count = Number(row[column]);
  if (!Number.isSafeInteger(count) || count < 0) databaseError(502);
  if (count >= limit) databaseError(429, 'daily_limit');
  row[column] = count + 1;
  textRow(sheet, number, row);
}

const TRIAL_TURNS = '체험 대화 이용';
const TRIAL_HEADERS = ['대화 요청 ID', '최초 이용 주체', '상태', '변경 시각', '답변 해시'];
const TRIAL_CLAIMS = '체험 계정 연결';
const TRIAL_CLAIM_HEADERS = ['게스트 해시', '회원 ID'];
const GUEST_TURN_LIMIT = 10;
const MEMBER_TURN_LIMIT = 30;
const TRIAL_PENDING_MS = 10 * 60000;
const TRIAL_VOICE_MS = 15 * 60000;
const TRIAL_ACTIONS = ['trial.reserve', 'trial.finish', 'trial.cancel', 'trial.voice'];

function isTrialHash(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

function guestClaims(book) {
  const sheet = book.getSheetByName(TRIAL_CLAIMS);
  return sheet ? tableRows(sheet) : [];
}

// 대화의 원래 소유자는 유지한다. 연결 한 행으로 진행 중인 대화까지 같은 회원 한도에 포함한다.
function claimGuestTrial(book, guestHash, memberId) {
  const sheet = initializeTab(book, TRIAL_CLAIMS, TRIAL_CLAIM_HEADERS);
  const count = sheet.getLastRow() - 1;
  if (count && sheet.getRange(2, 1, count, 1).createTextFinder(guestHash).matchEntireCell(true).findNext()) return;
  textRow(sheet, count + 2, [guestHash, memberId]);
}

function memberTrialOwners(claims, memberId) {
  const owners = new Set([memberId]);
  for (const [guestHash, linkedId] of claims) {
    if (linkedId === memberId) owners.add(guestHash);
  }
  return owners;
}

function removeMemberTrial(book, memberId) {
  const claims = book.getSheetByName(TRIAL_CLAIMS);
  const owners = memberTrialOwners(claims ? tableRows(claims) : [], memberId);
  const turns = book.getSheetByName(TRIAL_TURNS);
  if (turns) removeRows(turns, row => owners.has(row[1]));
  if (claims) removeRows(claims, row => row[1] === memberId);
}

function trialPrincipal(book, input) {
  const claims = guestClaims(book);
  if (input.sessionHash !== undefined) {
    if (input.guestHash !== undefined) databaseError(400);
    const { member } = authenticatedMember(authTabs(book), input.sessionHash, false);
    return { owner: member[0], owners: memberTrialOwners(claims, member[0]), memberId: member[0], limit: MEMBER_TURN_LIMIT };
  }
  if (!isTrialHash(input.guestHash)) databaseError(401);
  return {
    owner: input.guestHash, owners: new Set([input.guestHash]), limit: GUEST_TURN_LIMIT,
    claimed: claims.some(row => row[0] === input.guestHash),
  };
}

function completedTurn(row) {
  return row[2] === 'done' || row[2] === 'voiced';
}

function pendingTurn(row, now) {
  return row[2] === 'pending' && Number(row[3]) + TRIAL_PENDING_MS > now;
}

function canVoiceTurn(row, replyHash, now) {
  return row[2] === 'done' && row[4] === replyHash && Number(row[3]) + TRIAL_VOICE_MS > now;
}

function trialAction(book, input) {
  const principal = trialPrincipal(book, input);
  const action = input.action;
  // 이전 회원 앱은 음성 요청에 대화 ID를 보내지 않는다. 동일한 회원·답변의 미사용 영수증만 허용한다.
  const lookupByReply = action === 'trial.voice' && principal.memberId && input.turnId === undefined;
  if (!lookupByReply && (typeof input.turnId !== 'string'
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.turnId))) databaseError(400);
  if ((action === 'trial.finish' || action === 'trial.voice') && !isTrialHash(input.replyHash)) databaseError(400);

  const turnId = lookupByReply ? undefined : input.turnId.toLowerCase();
  let sheet = book.getSheetByName(TRIAL_TURNS);
  const last = sheet ? sheet.getLastRow() : 0;
  let rows = [];
  if (last > 0) {
    // 헤더와 이용 내역을 한 번에 읽어 잠금 중 시트 왕복을 줄인다.
    const [header, ...records] = sheet.getRange(1, 1, last, TRIAL_HEADERS.length).getValues();
    if (!TRIAL_HEADERS.every((value, i) => header[i] === value)) throw new Error('열 제목을 확인하세요.');
    rows = records;
  } else {
    sheet = initializeTab(book, TRIAL_TURNS, TRIAL_HEADERS);
  }
  const owned = rows.filter(row => principal.owners.has(row[1]));
  const now = Date.now();
  const completed = owned.filter(completedTurn).length;
  let index = rows.findIndex(row => row[0] === turnId);
  if (action === 'trial.reserve') {
    if (index !== -1) databaseError(409);
    if (principal.claimed || completed >= principal.limit) databaseError(429, 'trial_exhausted');
    if (completed + owned.filter(row => pendingTurn(row, now)).length >= principal.limit) databaseError(409);
    if (principal.memberId && input.dailyLimit !== undefined) reserveUsage(book, principal.memberId, 'chat', input.dailyLimit);
    if (input.replyHash !== undefined) {
      if (!isTrialHash(input.replyHash)) databaseError(400);
      textRow(sheet, rows.length + 2, [turnId, principal.owner, 'done', now, input.replyHash]);
      return { ok: true, exhausted: completed + 1 >= principal.limit };
    }
    textRow(sheet, rows.length + 2, [turnId, principal.owner, 'pending', now, '']);
    return { ok: true };
  }

  if (lookupByReply) {
    rows.forEach((row, i) => {
      if (principal.owners.has(row[1]) && canVoiceTurn(row, input.replyHash, now)
          && (index < 0 || Number(row[3]) >= Number(rows[index][3]))) index = i;
    });
  }
  const row = rows[index];
  if (!row || !principal.owners.has(row[1])) databaseError(409);

  if (action === 'trial.voice') {
    if (!canVoiceTurn(row, input.replyHash, now)) databaseError(409);
    if (principal.memberId && input.dailyLimit !== undefined) reserveUsage(book, principal.memberId, 'tts', input.dailyLimit);
    textRow(sheet, index + 2, [row[0], row[1], 'voiced', row[3], row[4]]);
    return { ok: true };
  }
  if (action === 'trial.cancel') {
    if (completedTurn(row)) databaseError(409);
    if (row[2] === 'pending') textRow(sheet, index + 2, [row[0], row[1], 'cancelled', now, '']);
    return { ok: true };
  }

  if (completedTurn(row)) {
    if (row[4] !== input.replyHash) databaseError(409);
    return { ok: true, exhausted: completed >= principal.limit };
  }
  if (!pendingTurn(row, now)) databaseError(409);
  textRow(sheet, index + 2, [row[0], row[1], 'done', now, input.replyHash]);
  return { ok: true, exhausted: completed + 1 >= principal.limit };
}

function memberAction(book, input) {
  if (TRIAL_ACTIONS.includes(input.action)) return trialAction(book, input);
  const tabs = authTabs(book);
  if (input.action === 'auth.login') return loginMember(book, tabs, input);
  if (input.action === 'auth.logout') {
    removeRows(tabs.sessions, row => row[0] === input.sessionHash);
    return { ok: true };
  }
  const deleting = input.action === 'auth.delete.prepare' || input.action === 'auth.delete.finish';
  if (deleting) {
    const receipt = 'deleted:' + input.sessionHash;
    if (tableRows(tabs.logins).some(row => row[0] === receipt)) return { ok: true, deleted: true };
    const session = tableRows(tabs.sessions).find(row => row[0] === input.sessionHash && Number(row[2]) > Date.now());
    // 회원 삭제 직후 통신이 끊겼다면 남아 있는 세션으로 삭제 완료를 복구한다.
    if (session && !tableRows(tabs.members).some(row => row[0] === session[1])) {
      textRow(tabs.logins, tabs.logins.getLastRow() + 1, [receipt, Date.now()]);
      removeRows(tabs.sessions, row => row[1] === session[1]);
      return { ok: true, deleted: true };
    }
  }
  const { member, number } = authenticatedMember(tabs, input.sessionHash, deleting || input.action === 'auth.session');
  if (input.action === 'auth.session') {
    if (input.guestHash !== undefined) {
      if (!isTrialHash(input.guestHash)) databaseError(400);
      if (member[7] === 'active') claimGuestTrial(book, input.guestHash, member[0]);
    }
    return { ok: true, user: publicMember(member) };
  }
  if (input.action === 'usage.reserve') {
    reserveUsage(book, member[0], input.service, input.limit);
    return { ok: true, user: publicMember(member) };
  }
  if (input.action === 'auth.delete.prepare') {
    member[7] = 'deleting';
    textRow(tabs.members, number, member);
    return { ok: true, identity: { provider: member[1], subject: member[2], name: member[3], credential: member[4] } };
  }
  if (input.action === 'auth.delete.finish') {
    // 삭제 중 표시는 끝까지 남긴다. 중간 실패 후 재시도해도 다른 기기의 기록이 부활하지 않는다.
    if (member[7] !== 'deleting') databaseError(409);
    const history = book.getSheetByName(LIVE);
    if (history) removeRows(history, row => row[1] === member[0]);
    removeMemberTrial(book, member[0]);
    const usage = book.getSheetByName(USAGE);
    if (usage) removeRows(usage, row => row[0] === member[0]);
    removeRows(tabs.sessions, row => row[1] === member[0] && row[0] !== input.sessionHash);
    tabs.members.deleteRow(number);
    textRow(tabs.logins, tabs.logins.getLastRow() + 1, ['deleted:' + input.sessionHash, Date.now()]);
    removeRows(tabs.sessions, row => row[1] === member[0]);
    return { ok: true };
  }
  if (input.action === 'history.append') {
    const row = input.row;
    if (!Array.isArray(row) || row.length !== HEADERS.length || !row.every(value => typeof value === 'string' && value.length <= 1400)) databaseError(400);
    // 사용자 ID는 인증된 세션에서만 결정한다. 클라이언트나 이전 API 서버가 넣은 ID를 신뢰하지 않는다.
    row[1] = member[0];
    const sheet = initializeTab(book, LIVE);
    const duplicate = tableRows(sheet).find(existing => existing[0] === row[0]);
    if (duplicate && duplicate[1] !== member[0]) databaseError(409);
    storeRow(sheet, row);
    return { ok: true, saved: true };
  }
  databaseError(400);
}

function loginMember(book, tabs, input) {
  if (input.guestHash !== undefined && !isTrialHash(input.guestHash)) databaseError(400);
  const identity = input.identity;
  if (!identity || !['kakao', 'apple'].includes(identity.provider) || typeof identity.subject !== 'string'
      || !identity.subject || identity.subject.length > 255 || typeof identity.name !== 'string'
      || identity.name.length > 80 || typeof identity.credential !== 'string' || identity.credential.length > 8000
      || typeof input.nonce !== 'string' || !/^[a-f0-9-]{36}$/.test(input.nonce)
      || !/^[a-f0-9]{64}$/.test(input.sessionHash) || !Number.isFinite(input.expiresAt)
      || input.expiresAt <= Date.now() || input.expiresAt > Date.now() + 31 * 86400000) databaseError(400);
  const now = Date.now();
  removeRows(tabs.logins, row => Number(row[1]) < now - 86400000);
  removeRows(tabs.sessions, row => Number(row[2]) <= now);
  if (tableRows(tabs.logins).some(row => row[0] === input.nonce)) databaseError(409);
  // nonce 재사용 검사를 회원 생성·세션 발급과 같은 스크립트 잠금 안에서 수행한다.
  textRow(tabs.logins, tabs.logins.getLastRow() + 1, [input.nonce, now]);
  const members = tableRows(tabs.members);
  const index = members.findIndex(row => row[1] === identity.provider && row[2] === identity.subject);
  const timestamp = new Date(now).toISOString();
  let member;
  if (index < 0) {
    member = [Utilities.getUuid(), identity.provider, identity.subject, identity.name, identity.credential, timestamp, timestamp, 'active'];
  } else {
    member = members[index];
    // 탈퇴 도중 끊긴 사용자는 다시 인증한 뒤 삭제를 이어갈 수 있다.
    if (identity.name) member[3] = identity.name;
    if (identity.credential) member[4] = identity.credential;
    member[6] = timestamp;
  }
  textRow(tabs.members, index < 0 ? tabs.members.getLastRow() + 1 : index + 2, member);
  if (input.guestHash && member[7] === 'active') claimGuestTrial(book, input.guestHash, member[0]);
  textRow(tabs.sessions, tabs.sessions.getLastRow() + 1, [input.sessionHash, member[0], input.expiresAt]);
  return { ok: true, user: publicMember(member) };
}
