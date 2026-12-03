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

const { companionFrame } = require('../src/companionRig.ts');
const { routes, sampleRoute } = require('../src/idleActivities.ts');
const { paintRig } = require('../src/rigMesh.ts');

test('복실이가 사과를 들어 올리는 동안 앞발이 얼굴 뒤로 사라지지 않는다', async t => {
  const skia = await require('canvaskit-wasm')();
  const atlas = skia.MakeImageFromEncoded(readFileSync(require.resolve('../assets/friends/boksil-idle.webp')));
  const shader = atlas.makeShaderOptions(skia.TileMode.Clamp, skia.TileMode.Clamp, skia.FilterMode.Linear, skia.MipmapMode.None);
  const paint = new skia.Paint();
  paint.setShader(shader);
  paint.setAntiAlias(true);
  const surface = skia.MakeSurface(256, 192);
  const canvas = surface.getCanvas();
  const origin = [128, 168];
  canvas.translate(...origin);
  t.after(() => { paint.delete(); shader.delete(); atlas.delete(); surface.delete(); });

  function tipPixels(pieces, tip) {
    const mesh = paintRig('boksil', pieces);
    const xy = points => points.flatMap(({ x, y }) => [x, y]);
    const vertices = skia.MakeVertices(skia.VertexMode.Triangles, xy(mesh.vertices), xy(mesh.textures), null, mesh.indices);
    canvas.clear(skia.TRANSPARENT);
    canvas.drawVertices(vertices, skia.BlendMode.SrcOver, paint);
    vertices.delete();
    surface.flush();
    return canvas.readPixels(origin[0] + Math.round(tip[0]) - 4, origin[1] + Math.round(tip[1]) - 4, {
      width: 9, height: 9, colorType: skia.ColorType.RGBA_8888,
      alphaType: skia.AlphaType.Unpremul, colorSpace: skia.ColorSpace.SRGB,
    });
  }

  const home = sampleRoute(routes.boksil, 0);
  for (let step = 0; step <= 20; step++) {
    const apple = step / 20;
    const { pieces } = companionFrame('boksil', home, 0, { apple, relax: 0 });
    const nearPaw = pieces.findLast(part => part.pawSkin?.foreleg);
    const tip = nearPaw.pawSkin.points.at(-1);
    // 발끝 주변에서 이 앞발을 빼도 색이 그대로라면 머리나 소품이 앞발을 가린 것이다.
    const full = tipPixels(pieces, tip);
    const withoutPaw = tipPixels(pieces.filter(part => part !== nearPaw), tip);
    let visible = 0;
    for (let i = 0; i < full.length; i += 4) {
      if ([0, 1, 2, 3].some(channel => Math.abs(full[i + channel] - withoutPaw[i + channel]) > 2)) visible++;
    }
    assert.ok(visible > 40, `들어 올린 비율 ${apple}, 보이는 발끝 ${visible}/81픽셀`);
  }
});
