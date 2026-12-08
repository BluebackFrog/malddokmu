import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';
const { createRequestHandler } = createRequire(import.meta.url)('expo-server/adapter/http');

// Combine the existing landing site and the exported Expo app into one origin.
const landing = resolve('landing/public/intro');
const client = resolve('dist/client');
const handle = createRequestHandler({ build: resolve('dist/server') });
const landingHtml = await readFile(join(landing, 'index.html'), 'utf8');
if (!landingHtml.includes('href="/talk"')) throw new Error('The landing page must link to /talk.');

await mkdir(client, { recursive: true });
await cp(landing, client, { recursive: true });
// 랜딩을 루트에 합친 뒤 Expo가 내보낸 두 하위 경로의 APK와 자산 사본을 정리한다.
for (const copy of [resolve('dist/intro'), join(client, 'intro')]) {
  await rm(copy, { recursive: true, force: true });
}
// Netlify의 ESM 함수에서도 Expo가 만든 CommonJS 라우트를 그대로 읽는다.
await writeFile(resolve('dist/server/package.json'), JSON.stringify({ type: 'commonjs' }) + '\n');
const server = createServer((req, res) => {
  void handle(req, res, () => { res.writeHead(404).end(); })
    .catch(() => { res.writeHead(500).end(); });
});
await new Promise((done, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', done);
});
try {
  for (const route of ['talk', 'guest', 'member', 'auth', 'privacy']) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/${route}`);
    if (!response.ok) throw new Error(`Rendering /${route} failed (${response.status}).`);
    await writeFile(join(client, route + '.html'), await response.text());
  }
} finally {
  await new Promise(done => server.close(done));
}
