const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../../public/intro/signup.js'), 'utf8');

function setup({ failFeedback = false, failVisits = false, url = 'https://example.test/' } = {}) {
  const button = { disabled: false };
  const message = { value: '', addEventListener(event, handler) { this[event] = handler; } };
  const status = { dataset: {} };
  const form = {
    querySelector: () => button,
    reportValidity: () => message.value.length > 0,
    reset() { message.value = ''; },
    setAttribute() {}, removeAttribute() {},
    addEventListener(event, handler) { this[event] = handler; }
  };
  const nodes = { '#feedback-form': form, '#feedback-message': message, '#feedback-status': status };
  const requests = [];
  const storage = { getItem: () => null, setItem() {} };
  const context = {
    URLSearchParams, AbortController, setTimeout, clearTimeout, crypto: { randomUUID: () => 'qa-visitor' },
    location: new URL(url), navigator: { userAgent: 'Mobile' },
    window: { localStorage: storage, sessionStorage: storage },
    document: { cookie: '', referrer: '', querySelector: selector => nodes[selector] },
    FormData: class { constructor() { return [['form-name', 'feedback'], ['message', message.value], ['bot-field', '']]; } },
    fetch: async (url, options) => {
      if (url === '/') {
        requests.push(options);
        const ok = !failFeedback;
        failFeedback = false;
        return { ok };
      }
      if (failVisits) throw Error('Visit service offline');
      return { ok: true, json: async () => ({ success: true }) };
    }
  };
  vm.runInNewContext(source, context);
  const submit = () => form.submit({ preventDefault() {} });
  return { message, status, button, requests, submit };
}

test('로컬 미리보기는 접수 성공으로 표시하지 않고 입력한 의견을 보존한다', async () => {
  const ui = setup({ url: 'http://127.0.0.1:5500/' });
  ui.message.value = '미리보기 확인';
  await ui.submit();
  assert.equal(ui.requests.length, 0);
  assert.equal(ui.status.dataset.state, 'preview');
  assert.equal(ui.message.value, '미리보기 확인');
});

test('빈 의견을 거절하고 같은 제출 중에는 한 번만 보낸다', async () => {
  const ui = setup();
  ui.message.value = '  ';
  await ui.submit();
  assert.equal(ui.requests.length, 0);
  ui.message.value = '  목소리가 잘 들려요.  ';
  await Promise.all([ui.submit(), ui.submit()]);
  assert.equal(ui.requests.length, 1);
  assert.equal(ui.requests[0].method, 'POST');
  assert.deepEqual(Object.fromEntries(new URLSearchParams(ui.requests[0].body)), {
    'form-name': 'feedback', message: '목소리가 잘 들려요.', 'bot-field': ''
  });
  assert.equal(ui.message.value, '');
  assert.equal(ui.status.dataset.state, 'success');
});

test('접수에 실패하면 의견을 보존하고 다시 보낼 수 있다', async () => {
  const ui = setup({ failFeedback: true });
  ui.message.value = '글자를 더 키우고 싶어요.';
  await ui.submit();
  assert.equal(ui.status.dataset.state, 'error');
  assert.equal(ui.button.disabled, false);
  assert.equal(ui.message.readOnly, false);
  assert.equal(ui.message.value, '글자를 더 키우고 싶어요.');
  await ui.submit();
  assert.equal(ui.status.dataset.state, 'success');
});

test('방문 통계가 중단돼도 의견을 받고 다음 의견을 따로 남길 수 있다', async () => {
  const ui = setup({ failVisits: true });
  ui.message.value = '친구를 쉽게 골랐어요.';
  await ui.submit();
  ui.message.value = '강아지 친구가 좋아요.';
  ui.message.input();
  assert.equal(ui.status.textContent, '');
  await ui.submit();
  assert.equal(ui.status.dataset.state, 'success');
  assert.equal(ui.requests.length, 2);
});
