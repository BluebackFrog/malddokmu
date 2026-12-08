// 같은 방문자 ID를 기준으로 첫 방문, 첫 답변, APK 요청을 연결합니다.
const { parseArgs, parseEnv } = require('node:util');
const { existsSync, readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { strict: assert } = require('node:assert');
function summarizeFinal(rows, { from = -Infinity, to = Infinity, campaigns, test = false } = {}) {
  const visitors = new Map();
  for (const row of rows) {
    if (row.test !== test) continue;
    const id = String(row.id || '').trim();
    const time = Date.parse(row.at);
    const kind = row.kind;
    if (!id || !Number.isFinite(time) || !['visit', 'reply', 'apk'].includes(kind)) continue;
    const record = visitors.get(id) || { reply: [], apk: [] };
    if (kind === 'visit' && (record.visit === undefined || time < record.visit)) {
      record.visit = time;
      const tag = String(row.utm || '').trim();
      // 기말 실험에서 태그가 없는 첫 실사용 방문은 에브리타임 유입으로 추정합니다.
      record.utm = !test && tag === '' ? 'everytime' : tag;
    }
    if (kind !== 'visit' && time < to) record[kind].push(time);
    visitors.set(id, record);
  }
  let n = 0, reply = 0, apk = 0, both = 0;
  for (const person of visitors.values()) {
    const first = person.visit;
    if (first === undefined || first < from || first >= to || (campaigns && !campaigns.includes(person.utm))) continue;
    const hasReply = person.reply.some(time => time >= first);
    const hasApk = person.apk.some(time => time >= first);
    n++;
    if (hasReply) reply++;
    if (hasApk) apk++;
    if (hasReply && hasApk) both++;
  }
  const converted = reply + apk - both;
  return { visitors: n, reply, apk, both, converted, rate: n ? converted / n : null };
}

function boundary(value, fallback) {
  if (value === undefined) return fallback;
  assert(/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value)), '시각에 시간대를 포함해 주세요.');
  return Date.parse(value);
}

function backendSettings() {
  if (process.env.CHAT_SHEETS_URL && process.env.CHAT_SHEETS_KEY) return process.env;
  const local = resolve(__dirname, '../../.env.local');
  if (existsSync(local)) return { ...parseEnv(readFileSync(local, 'utf8')), ...process.env };
  return {};
}

async function main() {
  const { values } = parseArgs({ options: { from: { type: 'string' }, to: { type: 'string' }, utm: { type: 'string' }, test: { type: 'boolean' } } });
  const from = boundary(values.from, -Infinity), to = boundary(values.to, Infinity);
  assert(from < to, '시작 시각이 종료 시각보다 빨라야 합니다.');
  const campaigns = values.utm?.split(',').map(item => item.trim());
  const { CHAT_SHEETS_URL: endpoint, CHAT_SHEETS_KEY: writer } = backendSettings();
  if (!endpoint || !writer) throw Error('말똑무 앱의 .env.local에서 CHAT_SHEETS_URL과 CHAT_SHEETS_KEY를 불러오세요.');
  const response = await fetch(endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'final.read', writer }),
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw Error('XyZ test 탭 조회 실패');
  const body = await response.json();
  if (body.ok !== true || !Array.isArray(body.rows)) throw Error('XyZ test 탭 응답 확인 필요');
  const r = summarizeFinal(body.rows, { from, to, campaigns, test: values.test });
  if (!values.test && campaigns?.includes('everytime')) {
    console.log('에브리타임 집계에는 첫 방문 UTM이 없는 방문자가 포함됩니다.');
  }
  console.log(`기말 실험 · ${values.test ? '테스트' : '실제 방문'} · ${values.utm ?? '모든 유입'}\n고유 방문자 N: ${r.visitors}\n웹앱 첫 답변: ${r.reply}\nAPK 다운로드 요청: ${r.apk}\n둘 다 한 방문자: ${r.both}\n전환 방문자 S: ${r.converted}\n전환율 S/N: ${r.rate === null ? '집계할 방문자 없음' : (100 * r.rate).toFixed(2) + '%'}`);
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { summarizeFinal };
