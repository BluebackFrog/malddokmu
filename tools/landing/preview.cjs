const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createReadStream } = require('node:fs');
const { pipeline } = require('node:stream/promises');

const root = path.resolve(__dirname, '../..', 'public/intro');
const port = Number(process.env.PORT || 5500);
const webappOrigin = process.env.WEBAPP_PREVIEW_ORIGIN || 'https://malddokmu.netlify.app';
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('PORT must be an integer between 1 and 65535.');
  process.exit(1);
}

function isWithinRoot(file) {
  const relative = path.relative(root, file);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

// 동영상 플레이어가 지정한 구간만 요청하면 그 바이트부터 재생한다.
function videoRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header || '');
  if (!match || (!match[1] && !match[2])) return;
  if (!match[1]) return { start: Math.max(0, size - Number(match[2])), end: size - 1 };
  const start = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return { start, end };
}

const server = http.createServer(async (request, response) => {
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(405, { Allow: 'GET, HEAD' });
    response.end();
    return;
  }

  let requested;
  try {
    requested = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  } catch {
    response.writeHead(400);
    response.end('Bad request');
    return;
  }
  // 정적 소개 페이지에서 웹앱으로 이동할 때는 앱을 실행 중인 서버로 연결한다.
  if (requested === '/talk') {
    response.writeHead(302, { Location: new URL('/talk', webappOrigin).href });
    response.end();
    return;
  }

  const file = path.resolve(root, `.${requested === '/' ? '/index.html' : requested}`);
  if (!isWithinRoot(file) || requested.includes('\0')) {
    response.writeHead(403);
    response.end('Forbidden');
    return;
  }

  try {
    const realFile = await fs.realpath(file);
    if (!isWithinRoot(realFile)) {
      response.writeHead(403);
      response.end('Forbidden');
      return;
    }
    const stat = await fs.stat(realFile);
    if (!stat.isFile()) { response.writeHead(404).end(); return; }
    const ext = path.extname(realFile);
    const apk = ext === '.apk';
    const video = ext === '.mp4';
    const range = video && request.method === 'GET' ? videoRange(request.headers.range, stat.size) : undefined;
    if (range && range.start > range.end) {
      response.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }).end();
      return;
    }
    response.writeHead(range ? 206 : 200, {
      'Content-Type': apk ? 'application/vnd.android.package-archive' : types[ext] || 'application/octet-stream',
      ...(apk && { 'Content-Disposition': "attachment; filename=malddokmu.apk; filename*=UTF-8''" + encodeURIComponent('말똑무.apk') }),
      ...(video && { 'Accept-Ranges': 'bytes' }),
      ...(range && { 'Content-Range': `bytes ${range.start}-${range.end}/${stat.size}` }),
      'Cache-Control': 'no-store',
      'Content-Length': range ? range.end - range.start + 1 : stat.size,
    });
    if (request.method === 'HEAD') response.end();
    else await pipeline(createReadStream(realFile, range), response);

  } catch (error) {
    if (response.headersSent || response.destroyed) return;
    response.writeHead(['ENOENT', 'ENOTDIR', 'EISDIR'].includes(error.code) ? 404 : 500);
    response.end('File unavailable');
  }
});

server.on('error', error => {
  console.error(error.code === 'EADDRINUSE'
    ? `Port ${port} is in use. Stop the other preview or choose a different PORT.`
    : error.message);
  process.exitCode = 1;
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Preview: http://127.0.0.1:${port}`);
  console.log('Uses the existing Google Sheets connection. Press Ctrl+C to stop.');
});
