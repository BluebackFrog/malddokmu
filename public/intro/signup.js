/* 방문 통계는 기존 시트에, 방문자가 남긴 의견은 Netlify Forms에 저장합니다. */
(() => {
  'use strict';
  const experimentId = 'final-app-use-v1';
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
    (params.get('test') !== '0' && (readStorage('sessionStorage', testKey) === '1' || readCookie('final_app_v1') === 'test'));
  const storageKey = `maldongmu:${experimentId}:${visitorId}:${isTest ? 'test' : 'live'}`;
  // 직접 재방문해도 첫 홍보 링크를 기억합니다.
  const campaign = readStorage('localStorage', `${storageKey}:utm`) || (params.get('utm') || '').trim();
  if (campaign) writeStorage('localStorage', `${storageKey}:utm`, campaign);
  // 새 탭과 APK 요청에도 같은 실험 구분이 전달되도록 방문 시점에 쿠키를 설정합니다.
  const mode = isTest ? 'test' : 'live';
  document.cookie = `final_app_v1=${mode}; Path=/; SameSite=Lax${isTest ? '' : '; Max-Age=15552000'}${location.protocol === 'https:' ? '; Secure' : ''}`;
  if (!isLocal) {
    const visitUrl = '/measure/final/visit?' + new URLSearchParams({ utm: campaign });
    async function saveVisit() {
      const response = await fetch(visitUrl, { method: 'POST', keepalive: true });
      if (!response.ok) throw Error('방문 기록 저장 실패');
    }
    void saveVisit().catch(() => saveVisit()).catch(() => console.warn('기말 실험 방문 기록 저장 실패'));
  }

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
