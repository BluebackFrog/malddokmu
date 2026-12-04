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
const { fitCharacter, followCharacter } = require('../src/characterMotion.ts');
const { greetingMesh, greetingSeconds, puppyGreetingClearance } = require('../src/greetingMotion.ts');
const { floor, floorAt, floorPlans, routes, sampleRoute } = require('../src/idleActivities.ts');
const { paintRig } = require('../src/rigMesh.ts');
const { rigArtwork } = require('../src/rigArtwork.ts');

test('긴 말풍선 아래에서도 인사·산책 내내 머리와 발이 대화 조작 영역에 가려지지 않는다', () => {
  const space = { y: 210, height: 240 };
  for (const [friend, track] of Object.entries(routes)) {
    const { scale, groundY } = fitCharacter(friend, 412, 820, space);
    function check(mesh, groundOffset, at) {
      for (const { y } of mesh.vertices) {
        const screenY = groundY + (groundOffset + y) * scale;
        if (screenY < space.y + 5 || screenY > space.y + space.height - 5) {
          assert.fail(`${friend} ${at} 화면 좌표 ${screenY}`);
        }
      }
    }
    for (let ms = 0; ms < track.at(-1).until; ms += 80) {
      const state = sampleRoute(track, ms);
      const frame = companionFrame(friend, state, ms / 1000, { apple: 0, relax: 0 });
      check(paintRig(friend, frame.pieces), floorAt(state.progress, friend) - floor, ms);
      if (state.handsFreeAtRest) {
        const offering = companionFrame(friend, state, ms / 1000, { apple: 1, relax: 0 });
        assert.ok(offering.pieces.some(piece => piece.tile === 18 && piece.scale !== 0));
        check(paintRig(friend, offering.pieces), floorAt(state.progress, friend) - floor, ms);
      }
    }
    for (let seconds = 0; seconds < greetingSeconds; seconds += 0.08) {
      check(greetingMesh(friend, seconds), 0, seconds);
    }
  }
});

test('산책 카메라는 양방향에서 캐릭터가 먼저 나서고 멈춘 뒤 같은 위치에 정착한다', () => {
  for (const frameMs of [16, 32, 64]) {
    for (const direction of [-1, 1]) {
      let camera = 0, actor = 0;
      for (let frame = 0; frame < 60; frame++) {
        actor += direction * 0.15 * frameMs;
        camera = followCharacter(camera, actor, frameMs, 22);
        const lead = direction * (actor - camera);
        assert.ok(lead > 0 && lead <= 22.001);
      }
      for (let ms = 0; ms < 2400; ms += frameMs) {
        const next = followCharacter(camera, actor, frameMs, 22);
        assert.ok(direction * (next - camera) >= 0 && direction * (actor - next) >= 0);
        camera = next;
      }
      assert.equal(camera, actor);
    }
  }
});

test('복실이와 호담이의 그림자는 네 발이 모두 뜬 구간에서만 퍼진다', () => {
  for (const friend of ['boksil', 'hodam']) {
    const track = routes[friend];
    for (const facing of [1, -1]) {
      const firstStep = track.findIndex(beat => beat.walking && beat.facing === facing);
      const start = track[firstStep - 1].until;
      const stride = 2 * floorPlans[friend].stepMs;
      function clearance(phase) {
        const at = start + stride * (1 + phase);
        return companionFrame(friend, sampleRoute(track, at), at / 1000, { apple: 0, relax: 0 }).clearance;
      }
      assert.equal(clearance(0.18), 0);
      assert.ok(clearance(0.47) > 12);
      assert.equal(clearance(0.72), 0);
    }
  }
  assert.equal(puppyGreetingClearance(0.25), 0);
  assert.ok(puppyGreetingClearance(0.55) > 20);
  assert.equal(puppyGreetingClearance(0.9), 0);
});

test('다섯 말동무가 소품을 내려놓고 발을 디딘 채 정면을 거쳐 돌아선다', () => {
  for (const friend of Object.keys(routes)) {
    const track = routes[friend];
    const views = [];
    for (const beat of track) {
      if (beat.pivotView === undefined) continue;
      const at = beat.until - 1;
      const state = sampleRoute(track, at);
      assert.equal(state.handsFreeAtRest, false);
      assert.equal(state.settling, true);
      const frame = companionFrame(friend, state, at / 1000, { apple: 1, relax: 0 });
      assert.equal(frame.clearance, 0);
      assert.equal(frame.held, -1);
      assert.equal(frame.pieces.length, 1);
      const pose = frame.pieces[0];
      const frontView = !floorPlans[friend].startsSeated && state.pivotView === 3;
      assert.equal(frame.mirror, frontView ? floorPlans[friend].leftward : state.facing === -1);
      views.push([state.progress, pose.tile - 35, state.facing === -1]);
    }
    const angles = friend === 'dodam' ? [2, 3, 2] : [0, 1, 2, 3, 2, 1, 0];
    const front = angles.indexOf(3);
    const atDestination = angles.map((angle, i) => [1, angle, i > front]);
    const atHome = angles.map((angle, i) => [0, angle, i <= front]);
    assert.deepEqual(views, [...atDestination, ...atHome, ...atDestination, ...atHome]);
  }
});

test('집에서는 인사하던 방향으로 돌아와 머물고 걸음을 떼기 전에 다시 길을 본다', () => {
  for (const friend of ['boksoon', 'deoksu', 'dodam']) {
    const track = routes[friend];
    const sideToFront = friend === 'dodam' ? [2, 3] : [0, 1, 2, 3];
    const departure = [], arrival = [];
    for (const beat of track.filter(beat => beat.from === 0 && beat.to === 0)) {
      const time = beat.until - 1;
      const view = sampleRoute(track, time, true).pivotView;
      if (view === undefined) continue;
      if (beat.pivotView === undefined) {
        assert.equal(sampleRoute(track, time, false).pivotView, undefined);
        departure.push(view);
      } else {
        arrival.push(view);
      }
    }
    const leaving = [...sideToFront].reverse();
    const returning = [...sideToFront, ...sideToFront.slice(1).map(() => 3)];
    assert.deepEqual(departure, [...leaving, ...leaving]);
    assert.deepEqual(arrival, [...returning, ...returning]);
  }
});

test('호담이가 앉거나 걸을 때 무릎과 팔꿈치의 줄무늬가 관절 중심에 붙어 있다', () => {
  const track = routes.hodam;
  const walkStart = track.find(beat => beat.walking).until;
  for (const at of [100, walkStart + 100, walkStart + 400]) {
    const frame = companionFrame('hodam', sampleRoute(track, at), at / 1000, { apple: 0, relax: 0 });
    const legs = frame.pieces.filter(part => part.limb);
    assert.equal(legs.length, 4);
    for (const leg of legs) {
      const { vertices, textures } = paintRig('hodam', [leg]);
      const [, v, , , , py] = rigArtwork.hodam[leg.tile];
      const jointRow = textures.findIndex(point => point.y === v + py + 2 * leg.limb.upper);
      assert.ok(jointRow >= 0);
      const a = vertices[jointRow], b = vertices[jointRow + 1];
      const [x, y] = leg.limb.joint;
      assert.ok(Math.hypot((a.x + b.x) / 2 - x, (a.y + b.y) / 2 - y) < 0.1);
    }
  }
});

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
  const open = paperAt((start + end) / 2);
  assert.ok(open.heightScale > 4 * folded.heightScale);
  let previous = folded;
  for (let ms = 560; ms <= 940; ms += 20) {
    const opening = paperAt(start + ms);
    const closing = paperAt(end - ms);
    assert.deepEqual([opening.x, opening.y, opening.angle], [folded.x, folded.y, folded.angle]);
    for (const axis of ['widthScale', 'heightScale']) {
      assert.equal(opening[axis], closing[axis]);
      assert.ok(opening[axis] >= previous[axis] && opening[axis] - previous[axis] < 0.08);
    }
    previous = opening;
  }
  assert.equal(previous.heightScale, open.heightScale);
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
