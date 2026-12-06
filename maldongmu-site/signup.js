/* 방문 통계는 기존 시트에, 방문자가 남긴 의견은 Netlify Forms에 저장합니다. */
(() => {
  'use strict';
  const endpoint = 'https://script.google.com/macros/s/AKfycbwKyA5uqY8L8gRc1wyxK_ihrfXGmX7XHKsyJ4XN3nOsk0bEhiQt8Qr6vI5Jb1ASrNwYAA/exec';
  const experimentId = 'family-recommendation-v1';
  const params = new URLSearchParams(location.search);
  function readStorage(store, key) {
    try { return window[store].getItem(key); } catch { return null; }
  }
  function writeStorage(store, key, value) {
    try { window[store].setItem(key, value); } catch { /* 저장 차단 시 현재 페이지에서는 계속 동작합니다. */ }
  }
  function readCookie(name) {
    try {
      const item = document.cookie.split('; ').find(part => part.startsWith(name + '='));
      return item ? decodeURIComponent(item.slice(name.length + 1)) : null;
    } catch { return null; }
  }
  const visitorId = readCookie('user') || readStorage('localStorage', 'maldongmu:visitor') ||
    (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
  try {
    document.cookie = `user=${encodeURIComponent(visitorId)}; Max-Age=15552000; Path=/; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`;
  } catch { /* 쿠키가 차단되어도 현재 방문 ID를 사용합니다. */ }
  writeStorage('localStorage', 'maldongmu:visitor', visitorId);

  const testKey = `maldongmu:${experimentId}:test`;
  if (['0', '1'].includes(params.get('test'))) writeStorage('sessionStorage', testKey, params.get('test'));
  const isLocal = location.protocol === 'file:' || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const isTest = isLocal || params.get('test') === '1' ||
    (params.get('test') !== '0' && readStorage('sessionStorage', testKey) === '1');
  const storageKey = `maldongmu:${experimentId}:${visitorId}:${isTest ? 'test' : 'live'}`;
  // 직접 재방문해도 첫 홍보 링크를 기억합니다.
  const campaign = readStorage('localStorage', `${storageKey}:utm`) || (params.get('utm') || '').trim();
  if (campaign) writeStorage('localStorage', `${storageKey}:utm`, campaign);
  const common = { id: visitorId, experiment_id: experimentId, utm: campaign, is_test: isTest };
  async function request(url, timeoutMs = 20000) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { signal: controller.signal, cache: 'no-store', credentials: 'omit' });
      if (!response.ok) throw new Error('Request failed');
      return await response.json();
    } finally { clearTimeout(timeout); }
  }
  async function insert(table, data) {
    const query = new URLSearchParams({ action: 'insert', table, data: JSON.stringify(data) });
    const result = await request(`${endpoint}?${query}`);
    if (result.success !== true) throw new Error('Save not confirmed');
  }
  async function saveVisit() {
    const ip = await request('https://jsonip.com', 3000).then(data => data.ip || 'unknown').catch(() => 'unknown');
    await insert('visitors', {
      ...common, time_stamp: new Date().toISOString(), landingUrl: location.href,
      referer: document.referrer, device: /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ? 'mobile' : 'desktop', ip
    });
  }
  saveVisit().catch(() => { /* 의견 접수는 방문 통계와 별도로 동작합니다. */ });

  const form = document.querySelector('#feedback-form');
  const message = document.querySelector('#feedback-message');
  const button = form.querySelector('button[type="submit"]');
  const status = document.querySelector('#feedback-status');
  message.addEventListener('input', () => {
    status.textContent = '';
    delete status.dataset.state;
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (button.disabled) return;
    message.value = message.value.trim();
    if (!form.reportValidity()) return;
    if (isLocal) {
      status.dataset.state = 'preview';
      status.textContent = '미리보기에서는 의견이 저장되지 않아요. 의견을 보내려면 공개 페이지를 이용해 주세요.';
      return;
    }

    const payload = new URLSearchParams(new FormData(form));
    button.disabled = true;
    message.readOnly = true;
    form.setAttribute('aria-busy', 'true');
    status.dataset.state = 'pending';
    status.textContent = '의견을 보내고 있어요.';
    try {
      const response = await fetch('/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: payload.toString()
      });
      if (!response.ok) throw new Error('Feedback submission failed');
      form.reset();
      status.dataset.state = 'success';
      status.textContent = '의견을 받았어요. 들려주셔서 고맙습니다.';
    } catch {
      status.dataset.state = 'error';
      status.textContent = '의견을 보내지 못했어요. 잠시 후 다시 눌러 주세요.';
    } finally {
      button.disabled = false;
      message.readOnly = false;
      form.removeAttribute('aria-busy');
    }
  });
})();
