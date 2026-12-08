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
      if (input.action === 'final.record' || input.action === 'final.read') result = finalExperimentAction(book, input);
      else if (input.action) result = memberAction(book, input);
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
const MEMBER_HEADERS = ['회원 ID', '로그인 제공자', '제공자 회원번호', '표시 이름', '연결 해제 정보 (암호화)', '가입 시각', '최근 로그인', '상태', '시니어 체험 자격'];
const SESSION_HEADERS = ['토큰 해시', '회원 ID', '만료 시각', '설치 해시'];
const LOGIN_HEADERS = ['요청 ID', '사용 시각'];
const USAGE = '회원별 이용 횟수';
const USAGE_HEADERS = ['회원 ID', '날짜 (한국)', 'AI 대화', '캐릭터 음성'];

// 구버전 열 제목이 정확히 일치할 때만 마지막 열을 추가한다.
function extendAuthTab(book, name, headers) {
  const existing = book.getSheetByName(name);
  if (!existing || existing.getLastColumn() !== headers.length - 1) return;
  const oldHeaders = headers.slice(0, -1);
  const actual = existing.getRange(1, 1, 1, oldHeaders.length).getValues()[0];
  if (!oldHeaders.every((header, index) => header === actual[index])) throw new Error('열 제목을 확인하세요.');
  existing.getRange(1, headers.length, 1, 1).setValues([[headers[headers.length - 1]]]);
}

function authTabs(book) {
  extendAuthTab(book, MEMBERS, MEMBER_HEADERS);
  extendAuthTab(book, SESSIONS, SESSION_HEADERS);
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

function publicMember(row, freeBeta) {
  return { id: row[0], provider: row[1], name: row[3], deleting: row[7] === 'deleting',
    freeTurnLimit: memberTurnLimit(row, freeBeta), canRequestSeniorConsent: !freeBeta && row[1] === 'kakao' && !row[8] };
}

function authenticatedMember(tabs, sessionHash, allowDeleting) {
  if (typeof sessionHash !== 'string' || !/^[a-f0-9]{64}$/.test(sessionHash)) databaseError(401);
  const sessions = tableRows(tabs.sessions);
  const sessionIndex = sessions.findIndex(row => row[0] === sessionHash && Number(row[2]) > Date.now());
  const session = sessions[sessionIndex];
  if (!session) databaseError(401);
  const members = tableRows(tabs.members);
  const index = members.findIndex(row => row[0] === session[1]);
  if (index < 0) databaseError(401);
  const member = members[index];
  if (member[7] !== 'active' && !(allowDeleting && member[7] === 'deleting')) databaseError(401);
  return { member, number: index + 2, session, sessionNumber: sessionIndex + 2 };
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
const BETA_GUEST_TURN_LIMIT = 20;
const BETA_MEMBER_TURN_LIMIT = 50;
const GUEST_TURN_LIMIT = 10;
const MEMBER_TURN_LIMIT = 20;
const SENIOR_TURN_LIMIT = 30;
const TRIAL_PENDING_MS = 10 * 60000;
const TRIAL_VOICE_MS = 15 * 60000;
const TRIAL_ACTIONS = ['trial.reserve', 'trial.finish', 'trial.cancel', 'trial.voice'];

function memberTurnLimit(member, freeBeta) {
  if (freeBeta) return BETA_MEMBER_TURN_LIMIT;
  if (member[1] === 'kakao') {
    const eligibility = member[8];
    if (eligibility === 'eligible') return SENIOR_TURN_LIMIT;
    if (typeof eligibility === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(eligibility)) {
      const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
      if (eligibility <= today) return SENIOR_TURN_LIMIT;
    }
  }
  return MEMBER_TURN_LIMIT;
}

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

// 테스트 대화도 같은 계정의 영수증이지만 일반 기기의 무료 이용분에는 포함하지 않는다.
const TEST_OWNER_PREFIX = 'test:';

function trialRowOwner(row) {
  const owner = row[1];
  return owner.startsWith(TEST_OWNER_PREFIX) ? owner.slice(TEST_OWNER_PREFIX.length) : owner;
}

function meteredTrial(row) {
  return !row[1].startsWith(TEST_OWNER_PREFIX);
}

function isBetaTestInstall(freeBeta, installHash) {
  return freeBeta === true && isTrialHash(installHash)
    && installHash === PropertiesService.getScriptProperties().getProperty('BETA_TEST_INSTALL_HASH');
}

function removeMemberTrial(book, memberId) {
  const claims = book.getSheetByName(TRIAL_CLAIMS);
  const owners = memberTrialOwners(claims ? tableRows(claims) : [], memberId);
  const turns = book.getSheetByName(TRIAL_TURNS);
  if (turns) removeRows(turns, row => owners.has(trialRowOwner(row)));
  if (claims) removeRows(claims, row => row[1] === memberId);
}

function trialPrincipal(book, input) {
  const claims = guestClaims(book);
  if (input.sessionHash !== undefined) {
    if (input.guestHash !== undefined) databaseError(400);
    const { member, session } = authenticatedMember(authTabs(book), input.sessionHash, false);
    const test = isBetaTestInstall(input.freeBeta, session[3]);
    return {
      owner: test ? TEST_OWNER_PREFIX + member[0] : member[0], owners: memberTrialOwners(claims, member[0]),
      memberId: member[0], expiresAt: Number(session[2]), limit: test ? Infinity : memberTurnLimit(member, input.freeBeta),
    };
  }
  if (!isTrialHash(input.guestHash)) databaseError(401);
  const test = isBetaTestInstall(input.freeBeta, input.guestHash);
  const limit = input.freeBeta ? BETA_GUEST_TURN_LIMIT : GUEST_TURN_LIMIT;
  return {
    owner: test ? TEST_OWNER_PREFIX + input.guestHash : input.guestHash, owners: new Set([input.guestHash]),
    limit: test ? Infinity : limit, claimed: !test && claims.some(row => row[0] === input.guestHash),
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

// 최신 회원 앱은 세션·연령·남은 횟수와 대화 예약을 한 번의 시트 요청에서 확인한다.
function enterMemberTurn(book, input) {
  const principal = trialPrincipal(book, input);
  if (!principal.memberId) databaseError(401);
  let state = 'reserved';
  try {
    trialAction(book, { ...input, action: 'trial.reserve' }, principal, true);
  } catch (error) {
    if (error.code === 'trial_exhausted') state = 'exhausted';
    else if (error.status === 409) state = 'busy';
    else throw error;
  }
  return { ok: true, memberId: principal.memberId, state };
}

function trialAction(book, input, principal = trialPrincipal(book, input), oneAtATime = false) {
  const action = input.action === 'trial.reserve' && input.prepareNext === true ? 'trial.prepare' : input.action;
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
  const owned = rows.filter(row => principal.owners.has(trialRowOwner(row)));
  const now = Date.now();
  const completed = owned.filter(row => meteredTrial(row) && completedTurn(row)).length;
  let index = rows.findIndex(row => row[0] === turnId);
  if (action === 'trial.prepare') {
    if (!isTrialHash(input.proofHash)) databaseError(400);
    if (principal.claimed || completed >= principal.limit) databaseError(429, 'trial_exhausted');
    if (index !== -1) databaseError(409);
    const pending = owned.filter(row => meteredTrial(row) && pendingTurn(row, now)).length;
    const available = principal.limit - completed - pending;
    // 대화방만 열어 둔 기기가 마지막 이용분을 차지하지 않게 한다.
    if (input.foreground !== true && available <= 1) return { ok: true, ready: false };
    if (available <= 0) databaseError(409);
    const until = Math.min(now + TRIAL_PENDING_MS - 180000, principal.expiresAt || Infinity);
    textRow(sheet, rows.length + 2, [turnId, principal.owner, 'pending', now, 'ready:' + input.proofHash]);
    return { ok: true, ready: true, until, sessionUntil: principal.expiresAt, memberId: principal.memberId };
  }
  if (action === 'trial.reserve') {
    if (index !== -1) databaseError(409);
    if (principal.claimed || completed >= principal.limit) databaseError(429, 'trial_exhausted');
    const pending = owned.filter(row => pendingTurn(row, now));
    if ((oneAtATime && pending.length > 0) || completed + pending.filter(meteredTrial).length >= principal.limit) databaseError(409);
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
      if (principal.owners.has(trialRowOwner(row)) && canVoiceTurn(row, input.replyHash, now)
          && (index < 0 || Number(row[3]) >= Number(rows[index][3]))) index = i;
    });
  }
  const row = rows[index];
  if (!row || !principal.owners.has(trialRowOwner(row))) databaseError(409);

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
  return { ok: true, exhausted: completed + Number(meteredTrial(row)) >= principal.limit };
}

const PAID_USAGE = '유료 API 이용';
const PAID_HEADERS = ['회원 ID', '대화 요청 ID', '종류', '호출 ID', '상태', '예약 (밀리원)', '차감 (밀리원)', '변경 시각', '적용 단가', '사용량', '답변 해시'];

function availableBudgetMilliKrw(book, memberId, usageRows) {
  if (!usageRows) {
    const sheet = book.getSheetByName(PAID_USAGE);
    usageRows = sheet ? tableRows(sheet) : [];
  }
  let balance = purchasedBudgetMilliKrw(book, memberId);
  for (const row of usageRows) {
    if (row[0] !== memberId || row[2] === 'turn') continue;
    if (!['held', 'settled'].includes(row[4])) databaseError(502);
    const amount = Number(row[4] === 'held' ? row[5] : row[6]);
    if (!Number.isSafeInteger(amount) || amount < 0) databaseError(502);
    balance -= amount;
  }
  if (!Number.isSafeInteger(balance)) databaseError(502);
  // 결제 취소로 충전 원금이 줄어들면 새로운 호출을 멈춘다.
  return Math.max(0, balance);
}

// 호출 ID는 서버가 발급한다. 로그아웃 직후 끝난 외부 호출도 쓰기 키로 정산할 수 있다.
function settlePaidUsage(book, input) {
  const sheet = book.getSheetByName(PAID_USAGE);
  if (!sheet || !Number.isSafeInteger(input.actual) || input.actual < 0) databaseError(400);
  const rows = tableRows(sheet);
  const index = rows.findIndex(row => row[3] === input.operationId && row[2] !== 'turn');
  if (index < 0) databaseError(409);
  const row = rows[index];
  // 공급자가 예외적으로 상한보다 더 보고하면 차액은 운영자가 부담한다. 실측치는 증빙에 보존한다.
  const debit = Math.min(input.actual, Number(row[5]));
  const details = JSON.stringify({ ...input.details, measuredMilliKrw: input.actual });
  if (row[4] === 'settled') {
    if (Number(row[6]) !== debit || row[9] !== details) databaseError(409);
    return { ok: true };
  }
  if (row[4] !== 'held') databaseError(409);
  row[4] = 'settled';
  row[6] = debit;
  row[7] = Date.now();
  row[9] = details;
  textRow(sheet, index + 2, row);
  return { ok: true };
}

function paidUsageAction(book, memberId, input) {
  const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
  const sheet = initializeTab(book, PAID_USAGE, PAID_HEADERS);
  const rows = tableRows(sheet);
  const now = Date.now();
  if (input.action === 'wallet.voiceTicket') {
    if (!isTrialHash(input.replyHash)) databaseError(400);
    const match = rows.slice().reverse().find(row => row[0] === memberId && row[2] === 'turn'
      && row[4] === 'ready' && row[10] === input.replyHash && Number(row[7]) + TRIAL_VOICE_MS > now
      && !rows.some(call => call[0] === memberId && call[1] === row[1] && call[2] === 'voice'));
    if (!match) databaseError(409);
    return { ok: true, turnId: match[1] };
  }
  if (typeof input.turnId !== 'string' || !uuid.test(input.turnId)) databaseError(400);
  const turnIndex = rows.findIndex(row => row[0] === memberId && row[1] === input.turnId && row[2] === 'turn');
  if (input.action === 'wallet.open') {
    if (!uuid.test(input.operationId)) databaseError(400);
    if (turnIndex >= 0) {
      if (rows[turnIndex][3] === input.operationId) return { ok: true };
      databaseError(409);
    }
    if (availableBudgetMilliKrw(book, memberId, rows) <= 0) databaseError(429, 'payment_required');
    textRow(sheet, rows.length + 2, [memberId, input.turnId, 'turn', input.operationId, 'open', 0, 0, now, '', '', '']);
    return { ok: true };
  }
  if (turnIndex < 0) databaseError(409);
  const turn = rows[turnIndex];
  if (input.action === 'wallet.reply') {
    if (!isTrialHash(input.replyHash)) databaseError(400);
    if (turn[4] === 'ready' && turn[10] === input.replyHash) return { ok: true };
    if (turn[4] !== 'open') databaseError(409);
    turn[4] = 'ready';
    turn[7] = now;
    turn[10] = input.replyHash;
    textRow(sheet, turnIndex + 2, turn);
    return { ok: true };
  }
  if (input.action !== 'wallet.reserve' || !uuid.test(input.operationId) || !Number.isSafeInteger(input.amount)
      || input.amount < 1 || !['model-1', 'model-2', 'model-3', 'voice'].includes(input.stage)) databaseError(400);
  const existing = rows.find(row => row[0] === memberId && row[1] === input.turnId && row[2] === input.stage);
  if (existing) {
    if (existing[3] === input.operationId && Number(existing[5]) === input.amount) return { ok: true };
    databaseError(409);
  }
  if (rows.some(row => row[3] === input.operationId)) databaseError(409);
  if (input.stage === 'voice') {
    if (turn[4] !== 'ready' || turn[10] !== input.replyHash || Number(turn[7]) + TRIAL_VOICE_MS <= now) databaseError(409);
  } else if (turn[4] !== 'open') databaseError(409);
  if (availableBudgetMilliKrw(book, memberId, rows) < input.amount) databaseError(429, 'payment_required');
  if (input.dailyLimit !== undefined && ['model-1', 'voice'].includes(input.stage)) {
    reserveUsage(book, memberId, input.stage === 'voice' ? 'tts' : 'chat', input.dailyLimit);
  }
  textRow(sheet, rows.length + 2, [memberId, input.turnId, input.stage, input.operationId, 'held', input.amount,
    0, now, JSON.stringify(input.rates), '', '']);
  return { ok: true };
}

// 승인된 행만 갱신한다. 서버가 늦게 재전송하거나 탈퇴로 행이 지워져도 새 행을 만들지 않는다.
function settlePreparedTrials(book, receipts) {
  if (!Array.isArray(receipts) || !receipts.length || receipts.length > 24) databaseError(400);
  const sheet = book.getSheetByName(TRIAL_TURNS);
  if (!sheet) return { ok: true };
  const rows = tableRows(sheet);
  const indices = new Map(rows.map((row, i) => [row[0], i]));
  for (const item of receipts) {
    if (!item || typeof item.proof !== 'string' || item.proof.length !== 36 || !Number.isSafeInteger(item.at)
        || (item.digest !== undefined && !isTrialHash(item.digest))) databaseError(400);
    const index = indices.get(item.id);
    if (index === undefined) continue;
    const row = rows[index];
    const proof = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, item.proof, Utilities.Charset.UTF_8)
      .map(b => ('0' + ((b + 256) % 256).toString(16)).slice(-2)).join('');
    if (row[4] !== 'ready:' + proof) databaseError(409);
    if (row[2] !== 'pending') continue;
    if (item.digest && (item.at < Number(row[3]) - 5000 || item.at > Number(row[3]) + TRIAL_PENDING_MS)) databaseError(409);
    row[2] = item.digest ? 'done' : 'cancelled';
    // 기존 앱이 이 행에서 별도의 음성 재생권을 발급받지 않도록 확인값을 유지한다.
    textRow(sheet, index + 2, row);
  }
  return { ok: true };
}

function memberAction(book, input) {
  if (input.action === 'trial.receipts') return settlePreparedTrials(book, input.receipts);
  if (input.action.startsWith('billing.')) return paymentAction(book, input);
  if (input.action === 'wallet.settle') return settlePaidUsage(book, input);
  if (input.action === 'trial.enter') return enterMemberTurn(book, input);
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
  const { member, number, session, sessionNumber } = authenticatedMember(tabs, input.sessionHash, deleting || input.action === 'auth.session');
  if (input.action === 'auth.session') {
    if (input.guestHash !== undefined) {
      if (!isTrialHash(input.guestHash)) databaseError(400);
      if (member[7] === 'active') {
        claimGuestTrial(book, input.guestHash, member[0]);
        // 기존 앱의 세션은 인증 서버가 처음 확인해 준 설치에 한 번만 연결한다.
        if (!session[3]) tabs.sessions.getRange(sessionNumber, 4, 1, 1).setValues([[input.guestHash]]);
      }
    }
    return { ok: true, user: publicMember(member, input.freeBeta) };
  }
  if (typeof input.action === 'string' && input.action.startsWith('wallet.')) return paidUsageAction(book, member[0], input);
  if (input.action === 'usage.reserve') {
    reserveUsage(book, member[0], input.service, input.limit);
    return { ok: true, user: publicMember(member, input.freeBeta) };
  }
  if (input.action === 'auth.delete.prepare') {
    member[7] = 'deleting';
    textRow(tabs.members, number, member);
    return { ok: true, memberId: member[0], identity: { provider: member[1], subject: member[2], name: member[3], credential: member[4] } };
  }
  if (input.action === 'auth.delete.finish') {
    // 삭제 중 표시는 끝까지 남긴다. 중간 실패 후 재시도해도 다른 기기의 기록이 부활하지 않는다.
    if (member[7] !== 'deleting') databaseError(409);
    const history = book.getSheetByName(LIVE);
    if (history) removeRows(history, row => row[1] === member[0]);
    const paid = book.getSheetByName(PAID_USAGE);
    if (paid) removeRows(paid, row => row[0] === member[0]);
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
    const rows = input.rows === undefined ? [input.row] : input.rows;
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > 8 || !rows.every(row =>
      Array.isArray(row) && row.length === HEADERS.length && row.every(value => typeof value === 'string' && value.length <= 1400))) databaseError(400);
    const sheet = initializeTab(book, LIVE);
    const last = sheet.getLastRow();
    // 본문 전체를 읽지 않고 ID와 소유자만 대조한 뒤, 새 기록을 한 번에 쓴다.
    const owners = new Map(last > 1 ? sheet.getRange(2, 1, last - 1, 2).getValues() : []);
    const fresh = [];
    const outcomes = rows.map(row => {
      if (owners.has(row[0])) return owners.get(row[0]) === member[0] ? 'saved' : 'retained';
      row[1] = member[0];
      owners.set(row[0], member[0]);
      fresh.push(row.map(value => /^[\s]*[=+@'-]/.test(value) ? "'" + value : value));
      return 'saved';
    });
    if (input.rows === undefined && outcomes[0] !== 'saved') databaseError(409);
    if (fresh.length) sheet.getRange(last + 1, 1, fresh.length, HEADERS.length).setNumberFormat('@').setValues(fresh);
    return { ok: true, saved: true, outcomes };
  }
  databaseError(400);
}

function loginMember(book, tabs, input) {
  if (input.guestHash !== undefined && !isTrialHash(input.guestHash)) databaseError(400);
  const identity = input.identity;
  if (!identity || !['kakao', 'apple', 'google'].includes(identity.provider) || typeof identity.subject !== 'string'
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
  if (input.consentMemberId !== undefined && (index < 0 || members[index][0] !== input.consentMemberId
      || members[index][7] !== 'active')) databaseError(401);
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
  // 이전 인증 서버가 필드를 보내지 않았으면 기존 자격을 유지한다. 새 서버의 빈 값은 미동의·확인 불가다.
  if (!input.freeBeta && identity.provider === 'kakao' && identity.seniorEligibility !== undefined) member[8] = identity.seniorEligibility;
  textRow(tabs.members, index < 0 ? tabs.members.getLastRow() + 1 : index + 2, member);
  if (input.guestHash && member[7] === 'active') claimGuestTrial(book, input.guestHash, member[0]);
  textRow(tabs.sessions, tabs.sessions.getLastRow() + 1, [input.sessionHash, member[0], input.expiresAt, input.guestHash || '']);
  return { ok: true, user: publicMember(member, input.freeBeta) };
}

// 결제 상태와 환불 누계는 한 주문의 한 행에 쓴다. 같은 승인 영수증을 다시 받아도 잔액이 중복되지 않는다.
const PAYMENT_ORDERS = '카카오페이 주문';
const PAYMENT_HEADERS = ['주문 ID', '회원 ID', '가맹점 CID', '복귀 키 해시', '준비 시각', '결제 TID', 'PC 결제창', '모바일 결제창', '상태', '취소 금액 (원)', '승인 요청 시각', '결제 채널'];

function purchasedBudgetMilliKrw(book, memberId) {
  const sheet = book.getSheetByName(PAYMENT_ORDERS);
  if (!sheet) return 0;
  let credit = 0;
  for (const row of tableRows(sheet)) {
    if (row[1] !== memberId || row[2] === 'TC0ONETIME' || row[8] !== 'paid') continue;
    const refunded = Number(row[9]);
    if (!Number.isInteger(refunded) || refunded < 0 || refunded > 2900) databaseError(502);
    credit += (2900 - refunded) * 800;
  }
  return credit;
}

function paymentAction(book, input) {
  const sheet = initializeTab(book, PAYMENT_ORDERS, PAYMENT_HEADERS);
  const rows = tableRows(sheet);
  const sessionAction = ['billing.begin', 'billing.status', 'billing.bind'].includes(input.action);
  const memberId = sessionAction ? authenticatedMember(authTabs(book), input.sessionHash).member[0] : null;
  if (input.action === 'billing.status' && !input.orderId) {
    const latest = rows.filter(row => row[1] === memberId).pop();
    if (!latest) return { ok: true, order: null, availableBudgetMilliKrw: availableBudgetMilliKrw(book, memberId) };
    input.orderId = latest[0];
  }
  if (typeof input.orderId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.orderId)) databaseError(400);
  const index = rows.findIndex(row => row[0] === input.orderId);
  let row = rows[index];
  if (row && memberId && row[1] !== memberId) databaseError(401);
  const now = Date.now();
  function save() { textRow(sheet, index < 0 ? sheet.getLastRow() + 1 : index + 2, row); }
  function order() {
    return { id: row[0], memberId: row[1], cid: row[2], createdAt: Number(row[4]), tid: row[5], pc: row[6], mobile: row[7],
      state: row[8], refunded: Number(row[9]), channel: row[11] };
  }
  if (input.action === 'billing.begin') {
    if (!isTrialHash(input.callbackHash) || !/^[A-Za-z0-9]{10}$/.test(input.cid) || !['web', 'sideload'].includes(input.channel)) databaseError(400);
    if (row) {
      if (row[2] !== input.cid || row[11] !== input.channel) databaseError(409);
      if (row[5] || row[8] !== 'pending') return { ok: true, order: order(), prepare: false };
      if (now - Number(row[4]) < 60000) databaseError(409);
    }
    // 준비 응답을 잃으면 새 키로 다시 준비한다. DB에 연결되지 않은 TID의 결제창은 사용자에게 보내지 않는다.
    row = [input.orderId, memberId, input.cid, input.callbackHash, now, '', '', '', 'pending', 0, 0, input.channel];
    save();
    return { ok: true, order: order(), prepare: true };
  }
  if (!row) databaseError(401);
  if (input.action === 'billing.status') return { ok: true, order: order(), availableBudgetMilliKrw: availableBudgetMilliKrw(book, memberId) };
  if (input.action === 'billing.bind') {
    if (row[3] !== input.callbackHash || row[8] !== 'pending' || row[5] || !/^[a-zA-Z0-9]{1,40}$/.test(input.tid)
        || rows.some(existing => existing[5] === input.tid)) databaseError(409);
    row[5] = input.tid;
    row[6] = input.pc;
    row[7] = input.mobile;
    save();
    return { ok: true };
  }
  // 브라우저 복귀에는 회원 세션을 넘기지 않는다. 복귀 키는 이 주문에만 사용한다.
  if (!input.operator && (!isTrialHash(input.callbackHash) || row[3] !== input.callbackHash)) databaseError(401);
  if (input.action === 'billing.inspect') return { ok: true, order: order() };
  if (input.action === 'billing.abandon') {
    // 취소 복귀와 승인이 겹치면 진행 중인 승인 조회가 최종 상태를 결정한다.
    if (row[8] === 'pending' && now - Number(row[10]) >= 60000) {
      row[8] = 'failed';
      row[6] = '';
      row[7] = '';
      save();
    }
    return { ok: true, order: order() };
  }
  if (input.action === 'billing.claimApproval') {
    const active = tableRows(authTabs(book).members).some(member => member[0] === row[1] && member[7] === 'active');
    if (!active) databaseError(401);
    const approve = row[8] === 'pending' && !!row[5] && now - Number(row[10]) >= 60000;
    if (approve) { row[10] = now; save(); }
    return { ok: true, approve };
  }
  if (input.action === 'billing.record') {
    if (!row[5] || row[5] !== input.tid) databaseError(409);
    if (input.state === 'paid') {
      if (!Number.isInteger(input.refunded) || input.refunded < 0 || input.refunded > 2900) databaseError(400);
      row[8] = 'paid';
      row[9] = Math.max(Number(row[9]), input.refunded);
    } else if (input.state === 'failed') {
      if (row[8] === 'pending') row[8] = 'failed';
    } else databaseError(400);
    row[6] = '';
    row[7] = '';
    save();
    return { ok: true, order: order() };
  }
  databaseError(400);
}

// XyZ test 탭은 표시 이름이 바뀌어도 같은 기록에 이어 쓸 수 있도록 시트 ID로 찾는다.
const FINAL_LABELS = { visit: '소개 페이지 방문', reply: '웹앱 첫 답변', apk: 'APK 다운로드 요청' };
const FINAL_HEADERS = ['기록 시각', '방문자 ID', '행동', '구분', '유입 경로', '기기', '방문 이후 전환', '원본 시각 (밀리초)'];

function finalExperimentSheet(book) {
  const sheet = book.getSheetById(1467659199);
  if (!sheet || book.getId() !== '1qb4PkOyDjZdLXWAKxLp3xwylGQv5Koq0XnE28e41iPU') throw Error('XyZ test 탭을 확인하세요.');
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, 6).setValues([['실제 고유 방문자', '웹앱 첫 답변', 'APK 요청', '둘 다 사용', '전환 방문자', '전환율']]);
    const unique = (conditions) => '=COUNTUNIQUEIFS(B5:B,B5:B,"<>",D5:D,"실제",' + conditions + ')';
    sheet.getRange('A2:F2').setFormulas([[
      unique('C5:C,"소개 페이지 방문"'), unique('G5:G,TRUE,C5:C,"웹앱 첫 답변"'),
      unique('G5:G,TRUE,C5:C,"APK 다운로드 요청"'), '=B2+C2-E2', unique('G5:G,TRUE'), '=IF(A2=0,"방문 대기",E2/A2)',
    ]]);
    sheet.getRange('F2').setNumberFormat('0.00%');
    sheet.getRange(4, 1, 1, FINAL_HEADERS.length).setValues([FINAL_HEADERS]);
    for (const range of ['A1:F1', 'A4:H4']) sheet.getRange(range).setBackground('#254e49').setFontColor('#ffffff').setFontWeight('bold');
    sheet.setColumnWidth(1, 170); sheet.setColumnWidth(2, 290); sheet.setColumnWidths(3, 5, 145);
    sheet.getRange('A5:A').setNumberFormat('yyyy-mm-dd hh:mm:ss');
    sheet.getRange('B5:F').setNumberFormat('@');
    sheet.hideColumns(8);
    sheet.setFrozenRows(4);
  }
  const headers = sheet.getRange('A4:H4').getValues()[0];
  if (!FINAL_HEADERS.every((name, i) => headers[i] === name)) throw Error('기말 실험 열 제목을 확인하세요.');
  return sheet;
}

function finalExperimentAction(book, input) {
  const sheet = finalExperimentSheet(book);
  const count = sheet.getLastRow() - 4;
  const rows = count ? sheet.getRange(5, 1, count, 8).getValues() : [];
  if (input.action === 'final.read') {
    return { ok: true, rows: rows.map(([, id, label, mode, utm, device, , epoch]) => ({
      at: new Date(epoch).toISOString(), id: String(id), kind: Object.keys(FINAL_LABELS).find(key => FINAL_LABELS[key] === label),
      test: mode === '테스트', utm, device,
    })), summary: sheet.getRange('A2:F2').getDisplayValues()[0], gid: sheet.getSheetId() };
  }
  const { at, id, kind, test, utm = '', device = '' } = input;
  const date = new Date(at);
  if (input.action !== 'final.record' || typeof at !== 'string' || !Number.isFinite(date.getTime()) ||
      typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(id) || !Object.prototype.hasOwnProperty.call(FINAL_LABELS, kind) ||
      typeof test !== 'boolean' || typeof utm !== 'string' || utm.length > 160 || /^[\s]*[=+@'-]/.test(utm) ||
      !['', 'mobile', 'desktop', 'test'].includes(device)) throw Error('기말 실험 기록 형식 오류');
  const label = FINAL_LABELS[kind], mode = test ? '테스트' : '실제';
  // 같은 요청의 재시도와 과거 행 재이관은 원래 시각을 유지한다.
  const firstReply = kind === 'reply' && input.firstReply === true;
  if (rows.some(row => String(row[1]) === id && row[2] === label && row[3] === mode &&
      (firstReply || row[7] === date.getTime()))) return { ok: true };
  const n = count + 5;
  const converted = '=AND(C' + n + '<>"소개 페이지 방문",COUNTIFS(B$5:B,B' + n + ',D$5:D,D' + n + ',C$5:C,"소개 페이지 방문",H$5:H,"<="&H' + n + ')>0)';
  sheet.getRange(n, 1, 1, 8).setValues([[date, id, label, mode, utm, device, converted, date.getTime()]]);
  return { ok: true };
}
