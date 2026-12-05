const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../maldongmu-site/signup.js'), 'utf8');

function setup({ failResponse = false, storage = new Map(), blockedStorage = false } = {}) {
  function element() {
    return { dataset: {}, attrs: {}, disabled: false, value: '', textContent: '', handlers: {},
      setAttribute(key, value) { this.attrs[key] = value; }, removeAttribute(key) { delete this.attrs[key]; },
      addEventListener(event, handler) { this.handlers[event] = handler; } };
  }
  const ids = ['signup-form', 'submit-email', 'submit-advice', 'submit', 'signup-status', 'signup-test-note'];
  const nodes = Object.fromEntries(ids.map(id => [`#${id}`, element()]));
  nodes['#signup-form'].reportValidity = () => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nodes['#submit-email'].value);
  nodes['#signup-form'].reset = () => { nodes['#submit-email'].value = ''; nodes['#submit-advice'].value = ''; };
  const entries = [], attempts = [];
  const store = { getItem(key) { if (blockedStorage) throw Error('blocked'); return storage.get(key) ?? null; },
    setItem(key, value) { if (blockedStorage) throw Error('blocked'); storage.set(key, value); } };
  const context = { URLSearchParams, AbortController, setTimeout, clearTimeout, crypto: { randomUUID: () => 'qa-visitor' },
    location: { search: '?utm=class', protocol: 'https:', hostname: 'example.test', href: 'https://example.test/?utm=class' },
    navigator: { userAgent: 'Desktop' }, window: { localStorage: store, sessionStorage: store },
    document: { cookie: '', referrer: '', querySelector: selector => nodes[selector] },
    fetch: async url => {
      if (url === 'https://jsonip.com') return { ok: true, json: async () => ({ ip: 'unknown' }) };
      const params = new URL(url).searchParams, table = params.get('table'), data = JSON.parse(params.get('data'));
      attempts.push({ table, data });
      const failed = failResponse && table === 'tab_final';
      if (failed) failResponse = false;
      else entries.push({ table, data });
      return { ok: true, json: async () => ({ success: !failed }) };
    }
  };
  vm.runInNewContext(source, context);
  return { nodes, entries, attempts, storage,
    signup: () => nodes['#signup-form'].handlers.submit({ preventDefault() {} }) };
}

test('유효한 이메일만 저장하고 빠른 중복 제출과 새로고침 후 재신청을 막는다', async () => {
  const ui = setup();
  await ui.signup();
  assert.equal(ui.entries.filter(e => e.table === 'tab_final').length, 0);
  ui.nodes['#submit-email'].value = ' qa@example.invalid ';
  await Promise.all([ui.signup(), ui.signup()]);
  assert.equal(ui.entries.filter(e => e.table === 'tab_final').length, 1);
  const email = ui.entries.at(-1).data;
  assert.equal(email.response_type, 'email');
  assert.equal(email.email, 'qa@example.invalid');
  assert.equal(email.recommendation, '');
  assert.equal(ui.nodes['#signup-status'].dataset.state, 'success');
  const reload = setup({ storage: ui.storage });
  assert.equal(reload.nodes['#submit'].disabled, true);
  await reload.signup();
  assert.equal(reload.attempts.filter(e => e.table === 'tab_final').length, 0);
});

test('출시 알림 저장 실패 후 같은 이메일로 재시도할 수 있다', async () => {
  const ui = setup({ failResponse: true });
  ui.nodes['#submit-email'].value = 'qa@example.invalid';
  await ui.signup();
  assert.equal(ui.nodes['#signup-status'].dataset.state, 'error');
  assert.equal(ui.nodes['#submit'].disabled, false);
  assert.equal(ui.nodes['#submit-email'].value, 'qa@example.invalid');
  await ui.signup();
  assert.equal(ui.entries.filter(e => e.table === 'tab_final').length, 1);
  assert.equal(ui.nodes['#signup-status'].dataset.state, 'success');
});

test('저장소가 차단되어도 이메일 신청이 같은 방문 ID로 저장된다', async () => {
  const ui = setup({ blockedStorage: true });
  ui.nodes['#submit-email'].value = 'qa@example.invalid';
  await ui.signup();
  assert.equal(ui.entries.at(-1).data.response_type, 'email');
  assert.equal(ui.entries.at(-1).data.id, ui.entries[0].data.id);
});
