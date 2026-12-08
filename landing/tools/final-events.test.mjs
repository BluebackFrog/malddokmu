import { test } from 'node:test';
import assert from 'node:assert/strict';
import handler from '../../netlify/edge-functions/final-usage.js';

test('실제 APK GET 200/206만 집계하고 원래 응답과 테스트 ID를 유지한다', async t => {
  const saved = [];
  t.after(() => delete globalThis.Netlify);
  const settings = new Map([['CHAT_SHEETS_URL', 'https://example.test/db'], ['CHAT_SHEETS_KEY', 'test-key']]);
  globalThis.Netlify = { env: settings };
  t.mock.method(globalThis, 'fetch', async (target, init) => {
    assert.equal(target, 'https://example.test/db');
    assert.equal(init.method, 'POST');
    saved.push(JSON.parse(init.body));
    return Response.json({ ok: true });
  });
  const origin = 'https://malddokmu.netlify.app';
  const headers = { origin, cookie: 'user=qa-1234; final_app_v1=test' };
  const jobs = [];
  for (const [method, status, type, cookies] of [
    ['GET', 200, 'application/vnd.android.package-archive', true], ['GET', 206, 'application/vnd.android.package-archive', true],
    ['HEAD', 200, 'application/vnd.android.package-archive', true], ['GET', 404, 'text/html', true],
    ['GET', 200, 'text/html', true], ['GET', 200, 'application/vnd.android.package-archive', false]
  ]) {
    const response = new Response(null, { status, headers: { 'content-type': type } });
    const req = new Request(origin + '/downloads/malddokmu.apk', { method, headers: cookies ? headers : {} });
    assert.equal(await handler(req, { next: async () => response, waitUntil: p => jobs.push(p) }), response);
  }
  await Promise.all(jobs);
  assert.equal(saved.length, 2);
  for (const path of ['visit?utm=class', 'reply']) {
    const res = await handler(new Request(origin + '/measure/final/' + path, { method: 'POST', headers }), {});
    assert.equal(res.status, 204);
  }
  assert.deepEqual(saved.map(r => r.kind), ['apk', 'apk', 'visit', 'reply']);
  assert.equal(saved[2].utm, 'class');
  assert.ok(saved.every(r => r.test === true && r.id === 'qa-1234' && r.action === 'final.record' && r.writer === 'test-key'));
});

test('기기에서 보관한 첫 답변은 처음 시각과 같은 방문자·실험 모드로만 전송한다', async t => {
  const origin = 'https://malddokmu.netlify.app';
  const at = '2026-12-06T01:00:00.000Z';
  const saved = [];
  globalThis.Netlify = { env: { get: () => 'test-value' } };
  t.after(() => delete globalThis.Netlify);
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    saved.push(JSON.parse(options.body));
    return Response.json({ ok: true });
  });
  const send = (cookie, time = at) => handler(new Request(origin + '/measure/final/reply', {
    method: 'POST', headers: { origin, cookie, 'x-final-visitor': 'test.person-a', 'x-final-reply-at': time },
  }), {});
  assert.equal((await send('user=person-b; final_app_v1=test')).status, 409);
  assert.equal((await send('user=person-a; final_app_v1=live')).status, 409);
  assert.equal((await send('user=person-a; final_app_v1=test', 'invalid')).status, 400);
  assert.equal((await send('user=person-a; final_app_v1=test')).status, 204);
  assert.deepEqual(saved.map(row => [row.id, row.test, row.at, row.firstReply]), [['person-a', true, at, true]]);
});
