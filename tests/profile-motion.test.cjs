const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const ts = require('typescript');

require.extensions['.ts'] = (module, file) => {
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  module._compile(outputText, file);
};

const { companionFrame, roomItems } = require('../src/companionRig.ts');
const { greetingMesh } = require('../src/greetingMotion.ts');
const { routes, sampleRoute } = require('../src/idleActivities.ts');

test('호담이가 두 발바닥을 높이 든 동안 한쪽만 흔든다', () => {
  function raisedPaws(seconds) {
    const mesh = greetingMesh('hodam', seconds);
    // 인사 원화에서 발바닥 조각을 사용하는 정점만 찾는다.
    return mesh.vertices.filter((_, i) => {
      const { x, y } = mesh.textures[i];
      return x >= 858 && x <= 915 && y >= 559 && y <= 631;
    });
  }
  const a = raisedPaws(1.08), b = raisedPaws(1.35);
  assert.equal(a.length, 8);
  assert.ok(a.every(point => point.y < -110));
  assert.deepEqual(a.slice(4), b.slice(4));
  assert.notDeepEqual(a.slice(0, 4), b.slice(0, 4));
});

test('덕수는 손을 뻗은 뒤 탁자 위 같은 위치에서 신문을 펼치고 접는다', () => {
  const track = routes.deoksu;
  const { start, end } = track.find(beat => beat.prop?.tile === 9).prop;
  const folded = roomItems('deoksu', -1).find(part => part.tile === 9);
  function paperAt(time) {
    const state = sampleRoute(track, time);
    const frame = companionFrame('deoksu', state, time / 1000, { apple: 0, relax: 0 });
    const papers = [...roomItems('deoksu', frame.held), ...frame.pieces].filter(part => part.tile === 9);
    assert.equal(papers.length, 1);
    return papers[0];
  }
  assert.deepEqual(paperAt(start + 550), folded);
  for (const time of [start + 561, (start + end) / 2, end - 561]) {
    const open = paperAt(time);
    assert.deepEqual([open.x, open.y, open.angle], [folded.x, folded.y, folded.angle]);
    assert.ok(open.heightScale > 4 * folded.heightScale);
  }
  assert.deepEqual(paperAt(end - 550), folded);
});

test('복실이가 몸을 숙여 냄새를 맡아도 앞다리 관절은 발바닥 위에 머문다', () => {
  const track = routes.boksil;
  const first = track.findIndex(beat => beat.cel === 16);
  const last = track.findIndex((beat, i) => i > first && beat.cel === 8);
  for (let time = track[first - 1].until; time < track[last - 1].until; time += 1000 / 60) {
    const state = sampleRoute(track, time);
    const frame = companionFrame('boksil', state, time / 1000, { apple: 0, relax: 0 });
    const forelegs = frame.pieces.filter(part => part.pawSkin?.foreleg);
    assert.equal(forelegs.length, 2);
    for (const { pawSkin } of forelegs) {
      const [, elbow, ankle, toes] = pawSkin.points;
      assert.ok(elbow[1] <= toes[1] && ankle[1] <= toes[1], `냄새 맡기 ${Math.round(time)}ms`);
    }
  }
});
