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

const { breathingScale, fitRestingScene, restingArt } = require('../src/characterMotion.ts');

test('완성 원화 크기와 투명 배경은 다섯 친구의 표시 치수와 일치한다', () => {
  for (const [friend, art] of Object.entries(restingArt)) {
    const image = readFileSync(require.resolve(`../assets/friends/${friend}-rest.webp`));
    // VP8X 헤더에 투명 채널과 원화 크기(24비트, 실제 값 - 1)가 들어 있다.
    assert.equal(image.toString('ascii', 12, 16), 'VP8X');
    assert.ok(image[20] & 0x10);
    assert.deepEqual([image.readUIntLE(24, 3) + 1, image.readUIntLE(27, 3) + 1], [art.width, art.height]);
    assert.ok(art.foot > 0 && art.foot < art.height);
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
        const stretch = breathingScale(frame / 120, actor.height);
        const top = onFloor - foot * stretch;
        const bottom = onFloor + (actor.height - foot) * stretch;
        assert.ok(top >= y && bottom <= y + available);
        assert.ok(actor.top - top <= 1.2 + 1e-7 && stretch >= 1);
      }
      assert.equal(breathingScale(0, actor.height), breathingScale(1, actor.height));
    }
    assert.equal(fitRestingScene(friend, 320, 600, { y: 0, height: 0 }).actor.height, 0);
  }
});
