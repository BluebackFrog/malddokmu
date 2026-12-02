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
    const demo = initializeTab(book, DEMO);
    rows.forEach(row => storeRow(demo, row));
    SpreadsheetApp.flush();
  } finally { lock.releaseLock(); }
}

function initializeTab(book, name) {
  const sheet = book.getSheetByName(name) || book.insertSheet(name);
  if (!sheet.getLastRow()) {
    sheet.appendRow(HEADERS);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, HEADERS.length).setBackground('#254e49').setFontColor('#ffffff').setFontWeight('bold');
    sheet.setColumnWidths(9, 2, 280);
  }
  const actual = sheet.getRange(1, 1, 1, HEADERS.length).getValues()[0];
  if (!HEADERS.every((h, i) => actual[i] === h)) throw new Error('열 제목을 확인하세요.');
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
  let saved = false;
  try {
    const {writer, row} = JSON.parse(e.postData.contents);
    const props = PropertiesService.getScriptProperties();
    if (typeof writer !== 'string' || !Array.isArray(row) || row.length !== HEADERS.length ||
        !row.every(s => typeof s === 'string' && s.length <= 1400)) throw new Error('요청 형식 오류');
    const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, writer, Utilities.Charset.UTF_8)
      .map(b => ('0' + ((b + 256) % 256).toString(16)).slice(-2)).join('');
    if (digest !== props.getProperty('WRITER_SHA256')) throw new Error('쓰기 인증 실패');
    const lock = LockService.getScriptLock();
    lock.waitLock(8000);
    try {
      const sheet = SpreadsheetApp.openById(props.getProperty('SPREADSHEET_ID')).getSheetByName(LIVE);
      if (!sheet) throw new Error('대화 기록 탭을 찾을 수 없습니다.');
      storeRow(sheet, row);
      SpreadsheetApp.flush();
      saved = true;
    } finally { lock.releaseLock(); }
  } catch {
    console.warn('대화 기록 저장 실패');
  }
  return ContentService.createTextOutput(JSON.stringify({saved})).setMimeType(ContentService.MimeType.JSON);
}
