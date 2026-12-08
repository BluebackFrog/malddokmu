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

const { breathLift, idleAngle, mouthOpening, fitRestingScene, restingArt } = require('../src/characterMotion.ts');

require.extensions['.webp'] = (module, file) => { module.exports = file; };
const { layers } = require('../src/restingLayers.ts');

function transparentWebpSize(path) {
  const image = readFileSync(path);
  if (image.toString('ascii', 12, 16) === 'VP8L') {
    const packed = image.readUInt32LE(21);
    assert.ok((packed >>> 28) & 1);
    return [(packed & 0x3fff) + 1, ((packed >>> 14) & 0x3fff) + 1];
  }
  assert.equal(image.toString('ascii', 12, 16), 'VP8X');
  assert.ok(image[20] & 0x10);
  return [image.readUIntLE(24, 3) + 1, image.readUIntLE(27, 3) + 1];
}

test('다섯 친구의 원화와 모든 움직이는 조각이 실제 그림판 안에 들어온다', () => {
  for (const [friend, art] of Object.entries(restingArt)) {
    const atlas = layers[friend];
    assert.deepEqual(transparentWebpSize(require.resolve(`../assets/friends/${friend}-rest.webp`)), [art.width, art.height]);
    assert.deepEqual(transparentWebpSize(atlas.source), [art.width, atlas.height]);
    assert.ok(0 < atlas.chest[0] && atlas.chest[0] < atlas.chest[1] && atlas.chest[1] < art.foot && art.foot < art.height);
    for (const [x, y, w, h, row] of [atlas.mouth, ...atlas.joints.map(joint => joint.tile)]) {
      assert.ok(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= art.width && y + h <= art.height);
      assert.ok(row >= art.height && row + h <= atlas.height);
    }
    assert.ok(atlas.mouth[1] + atlas.mouth[3] < atlas.chest[0]);
  }
});

test('작은 대화 공간에서도 호흡 내내 전신이 들어오고 발과 방의 바닥이 일치한다', () => {
  for (const [friend, art] of Object.entries(restingArt)) {
    for (const [width, height, y, available] of [[320, 610, 212, 120], [412, 820, 154, 432], [768, 1024, 195, 540]]) {
      const { actor, foot, room } = fitRestingScene(friend, width, height, { y, height: available });
      const onFloor = actor.top + foot;
      assert.ok(actor.height > 0 && actor.left >= 0 && actor.left + actor.width <= width);
      assert.ok(Math.abs(onFloor - (room.top + room.height * art.roomY / 768)) < 1e-7);
      assert.ok(Math.abs(width / 2 - (room.left + room.width * art.roomX / 512)) < 1e-7);
      assert.ok(room.left <= 1e-7 && room.top <= 1e-7 && room.left + room.width >= width - 1e-7 && room.top + room.height >= height - 1e-7);
      for (let frame = 0; frame <= 120; frame++) {
        const { lift, breathPeriod } = layers[friend];
        const rise = breathLift(breathPeriod * frame / 120, breathPeriod, lift, actor.height / art.height) * actor.height / art.height;
        assert.ok(actor.top - rise >= y && actor.top + actor.height <= y + available);
        assert.ok(rise >= 0 && rise <= 2);
      }
    }
    assert.equal(fitRestingScene(friend, 320, 600, { y: 0, height: 0 }).actor.height, 0);
  }
});

test('대기 동작에는 쉼이 있고 도담이는 턱을 괸 자세를 유지한다', () => {
  const samples = friend => Array.from({ length: 1200 }, (_, i) => idleAngle(friend, i / 60));
  assert.ok(samples('dodam').every(angle => angle === 0));
  for (const friend of ['boksil', 'hodam', 'boksoon', 'deoksu']) {
    const angles = samples(friend);
    assert.ok(angles.some(angle => angle > 1));
    assert.ok(angles.filter(angle => angle === 0).length > angles.length / 3);
    assert.ok(angles.slice(1).every((value, i) => Math.abs(value - angles[i]) < 2.5));
  }
  assert.ok(Math.max(...samples('hodam')) < Math.max(...samples('boksil')));
});

test('낭독할 때 입은 한 어절에 네 번 열리고 쉼표 구간에서 완전히 닫힌다', () => {
  const values = Array.from({ length: 169 }, (_, i) => mouthOpening(i / 100));
  const peaks = values.filter((v, i) => v > 0.7 && v > values[i - 1] && v >= values[i + 1]);
  assert.equal(peaks.length, 4);
  assert.equal(values[0], 0);
  assert.ok(values.slice(139).every(v => v === 0));
  assert.ok(values.slice(1).every((v, i) => Math.abs(v - values[i]) < 0.11));
});
