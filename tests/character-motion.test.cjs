const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

const filename = require.resolve('../src/characterMotion.ts');
const { outputText } = ts.transpileModule(readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const context = { exports: {} };
runInNewContext(outputText, context, { filename });
const { advancePose, characterUniforms, poseFrames } = context.exports;

test('reversing a gesture keeps the current drawing; a third pose waits for the handoff', () => {
  const idle = { from: 'listen', to: 'listen', start: 0 };
  const duration = poseFrames('boksil');
  const change = advancePose(idle, 'apple', 50, duration);
  const tick = 52;
  const reversed = advancePose(change, 'listen', tick, duration);
  const before = characterUniforms('boksil', change, tick, 0, 50);
  const after = characterUniforms('boksil', reversed, tick, 0, 50);
  assert.equal(before.partsNow[0], after.partsBefore[0]);
  assert.equal(before.partsBefore[0], after.partsNow[0]);
  assert.ok(Math.abs(before.blend + after.blend - 1) < 1e-10);
  assert.ok(Math.abs(before.tailAngle - after.tailAngle) < 1e-10);
  assert.ok(Math.hypot(before.pawAt[0] - after.pawAt[0], before.pawAt[1] - after.pawAt[1]) < 1e-9);
  assert.equal(advancePose(change, 'wave', tick, duration), change);
  const next = advancePose(change, 'wave', 50 + duration, duration);
  assert.equal(next.from, 'apple');
  assert.equal(next.to, 'wave');
  assert.equal(advancePose(next, 'wave', 50 + 2 * duration, duration).from, 'wave');
});

test('Boksil keeps the far paw on a continuous path in every pose pair', () => {
  const poses = ['listen', 'relax', 'wave', 'apple'];
  for (const from of poses) for (const to of poses) {
    const duration = poseFrames('boksil');
    const seated = pose => characterUniforms('boksil', { from: pose, to: pose, start: 0 }, 0, 0, null);
    let previous;
    for (let tick = 0; tick <= duration; tick++) {
      const { pawAt, pawWeights } = characterUniforms('boksil', { from, to, start: 0 }, tick, 0, null);
      if (tick === 0) assert.deepEqual(pawAt, seated(from).pawAt);
      if (tick === duration) assert.deepEqual(pawAt, seated(to).pawAt);
      assert.ok(pawWeights[0] >= 0 && pawWeights[1] >= 0 && pawWeights[0] + pawWeights[1] <= 1);
      assert.ok(Math.hypot(pawAt[0] - 254, pawAt[1] - 245) > 40, 'room for a full-size paw at the wrist');
      if (previous) assert.ok(Math.hypot(pawAt[0] - previous[0], pawAt[1] - previous[1]) < 27);
      previous = pawAt;
    }
  }
});

test('a reply triggers one nod and a delayed ear movement while the feet stay put', () => {
  const pose = { from: 'relax', to: 'relax', start: 0 };
  const sample = (friend, tick, reaction) => characterUniforms(friend, pose, tick, 0, reaction);
  const idle = sample('boksil', 4, null);
  const early = sample('boksil', 4, 0);
  assert.ok(early.nod > idle.nod);
  assert.equal(early.earAngle, idle.earAngle);
  assert.ok(sample('boksil', 9, 0).earAngle > sample('boksil', 9, null).earAngle);
  assert.equal(sample('deoksu', 9, 0).earAngle, 0);
  assert.deepEqual(sample('boksil', 40, 0), sample('boksil', 40, null));
  assert.deepEqual(early.foot, idle.foot);
  const greeting = { from: 'wave', to: 'wave', start: 0 };
  assert.notEqual(characterUniforms('boksil', greeting, 8, 0, 0).partsNow[2], 0);
  assert.equal(characterUniforms('boksil', greeting, 35, 0, 0).partsNow[2], 0);
});

test('the actual atlas and shader keep all four of Boksil’s paws opaque during a lift', async t => {
  const skia = await require('canvaskit-wasm')();
  const shaderPath = require.resolve('../src/characterShader.ts');
  const code = ts.transpileModule(readFileSync(shaderPath, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  });
  const shaderModule = { exports: {}, require: () => ({ Skia: skia }) };
  runInNewContext(code.outputText, shaderModule, { filename: shaderPath });
  const effect = shaderModule.exports.characterShader;
  const atlas = skia.MakeImageFromEncoded(readFileSync(require.resolve('../assets/friends/boksil-poses.webp')));
  const texture = atlas.makeShaderOptions(skia.TileMode.Clamp, skia.TileMode.Clamp, skia.FilterMode.Nearest, skia.MipmapMode.None);
  const surface = skia.MakeSurface(368, 416);
  const paint = new skia.Paint();
  t.after(() => { paint.delete(); surface.delete(); texture.delete(); atlas.delete(); effect.delete(); });
  const canvas = surface.getCanvas();
  const info = { width: 5, height: 5, colorType: skia.ColorType.RGBA_8888, alphaType: skia.AlphaType.Unpremul, colorSpace: skia.ColorSpace.SRGB };
  function checkPaw(x, y, frame) {
    const pixels = canvas.readPixels(Math.round(x) - 2, Math.round(y) - 2, info);
    for (let i = 3; i < pixels.length; i += 4) assert.ok(pixels[i] >= 245, frame + ' missing paw at ' + [x, y]);
  }
  for (const [from, to] of [['listen', 'apple'], ['apple', 'wave'], ['wave', 'relax']]) {
    for (let tick = 0; tick <= poseFrames('boksil'); tick++) {
      const values = characterUniforms('boksil', { from, to, start: 0 }, tick, 0, 0);
      const uniforms = new Float32Array(effect.getUniformFloatCount());
      for (let i = 0; i < effect.getUniformCount(); i++) {
        const value = values[effect.getUniformName(i)];
        uniforms.set(Array.isArray(value) ? value : [value], effect.getUniform(i).slot);
      }
      const shader = effect.makeShaderWithChildren(uniforms, [texture]);
      paint.setShader(shader);
      canvas.clear(skia.TRANSPARENT);
      const paws = [[145, 370], [213, 377], [285, 363], values.pawAt];
      if (values.pawAt[1] === 367) paws.push([247, 373]); // Transparent in the old listening drawing.
      for (const [x, y] of paws) canvas.drawRect(skia.XYWHRect(Math.round(x) - 3, Math.round(y) - 3, 7, 7), paint);
      surface.flush();
      shader.delete();
      const frame = from + ' to ' + to + ', frame ' + tick;
      for (const [x, y] of paws) checkPaw(x, y, frame);
    }
  }
});
