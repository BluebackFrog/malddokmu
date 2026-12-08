const { test } = require('node:test');
const assert = require('node:assert/strict');
const { summarizeFinal } = require('./final-report.cjs');

function event(id, path, time, extra) {
  return { id, test: false, at: new Date(time).toISOString(),
    kind: { '/': 'visit', '/talk': 'reply', '/downloads/malddokmu.apk': 'apk' }[path], utm: 'class', ...extra };
}
test('첫 방문 집단에서 중복, 실패, 실험 외 기록을 제외하고 두 전환의 합집합을 센다', () => {
  const apk = '/downloads/malddokmu.apk';
  const rows = [
    event('both', '/talk', 1), event('both', '/talk', 8), event('both', apk, 5), event('both', apk, 6),
    event('both', '/', 7, { utm: 'other' }), event('both', '/', 3),
    event('web', '/', 3), event('web', '/talk', 4), event('apk', '/', 7), event('apk', apk, 7),
    event('visit', '/', 6), event('visit', '/download', 7), event('visit', '/talk', 10),
    event('no-landing', '/talk', 6), event('test', '/', 4, { test: true }),
    event('previous', '/', 1), event('previous', '/', 4), event('previous', '/talk', 6),
    event('other', '/', 3, { utm: 'other' })
  ];
  assert.deepEqual(summarizeFinal(rows, { from: 3, to: 10, campaigns: ['class'] }),
    { visitors: 4, reply: 2, apk: 2, both: 1, converted: 3, rate: .75 });
  assert.equal(summarizeFinal([], {}).rate, null);
});

test('실사용 첫 방문의 빈 태그만 에브리타임으로 추정한다', () => {
  const rows = [
    event('untagged', '/', 3, { utm: 'dc_game' }),
    event('untagged', '/', 1, { utm: '' }),
    event('untagged', '/talk', 2, { utm: '' }),
    event('tagged', '/', 1, { utm: 'everytime' }),
    event('dc', '/', 1, { utm: 'dc_game' }),
    event('dc', '/downloads/malddokmu.apk', 2, { utm: '' }),
    event('community', '/', 1, { utm: 'community' }),
    event('community', '/', 2, { utm: '' }),
    event('qa', '/', 1, { utm: '', test: true }),
  ];
  assert.deepEqual(summarizeFinal(rows, { campaigns: ['everytime'] }),
    { visitors: 2, reply: 1, apk: 0, both: 0, converted: 1, rate: 0.5 });
  assert.equal(summarizeFinal(rows, { campaigns: ['dc_game'] }).apk, 1);
  assert.equal(summarizeFinal(rows, { campaigns: ['community'] }).visitors, 1);
  assert.equal(summarizeFinal(rows, { campaigns: ['everytime'], test: true }).visitors, 0);
});
