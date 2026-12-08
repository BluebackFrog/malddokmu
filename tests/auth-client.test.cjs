const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const sessionKey = 'malddokmu.auth.session.v1';
const pendingKey = 'malddokmu.auth.pending.v1';
const guestKey = 'malddokmu.trial.guest.v1';
const guestToken = 'server-issued-test-credential';
const session = { token: 'example-session', expiresAt: Date.now() + 600_000, user: { id: 'example-member', provider: 'apple', name: '예시' } };
const filename = require.resolve('../src/auth/client.ts');
const script = ts.transpileModule(readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const stateFile = require.resolve('../src/auth/state.ts');
const stateScript = ts.transpileModule(readFileSync(stateFile, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function guestScript(native) {
  const file = require.resolve(native ? '../src/auth/guestDevice.native.ts' : '../src/auth/guestDevice.ts');
  return ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
}
const nativeGuestScript = guestScript(true), browserGuestScript = guestScript(false);
function mobileLoginResponse(session) { return Response.json({ ...session, guestToken }); }

function openApp(storage, fetch, cleaned = [], secureStore = {}) {
  const state = {};
  vm.runInNewContext(stateScript, { exports: state }, { filename: stateFile });
  const dependencies = {
    'expo-secure-store': {
      getItemAsync: async key => storage.get(key) ?? null,
      setItemAsync: async (key, value) => { storage.set(key, value); },
      deleteItemAsync: async key => { storage.delete(key); },
      ...secureStore,
    },
    'react-native': { Platform: { OS: secureStore.browser ? 'web' : secureStore.platform ?? 'android' } },
    'expo-crypto': {
      getRandomBytes: () => new Uint8Array(32),
      CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
      digestStringAsync: async () => 'example-challenge',
    },
    'expo-web-browser': { openAuthSessionAsync: secureStore.openAuthSessionAsync ?? (async () => ({ type: 'dismiss' })) },
    'expo-apple-authentication': {
      isAvailableAsync: async () => true, AppleAuthenticationScope: { FULL_NAME: 1 },
      signInAsync: async ({ state }) => ({ state, authorizationCode: 'apple-code' }),
    },
    '@react-native-seoul/kakao-login': { login: async () => ({ accessToken: 'kakao-token' }) },
    '../conversationStorage': { clearConversation: async id => { cleaned.push(['conversation', id]); } },
    '../history/device': { clearHistory: async id => { cleaned.push(['history', id]); } },
    './state': state,
  };
  const guest = {};
  vm.runInNewContext(secureStore.browser ? browserGuestScript : nativeGuestScript, {
    exports: guest, fetch, AbortSignal, require: name => dependencies[name],
  });
  dependencies['./guestDevice'] = guest;
  const exports = {};
  vm.runInNewContext(script, {
    exports, fetch, AbortSignal, URL, window: secureStore.browser, require: name => {
      assert.ok(Object.hasOwn(dependencies, name), name);
      return dependencies[name];
    },
  }, { filename });
  return { ...exports, guest, currentSession: state.getSession, invalidateSession: state.invalidateSession };
}

test('웹은 세 제공자의 브라우저 인증을 마치고 새 탭에서 현재 회원을 복원한다', async () => {
  for (const provider of ['kakao', 'apple', 'google']) {
    const tab = new Map();
    const destination = 'https://example.test/authorize';
    let navigated;
    const browser = { location: { assign: url => { navigated = url; } }, sessionStorage: {
      getItem: key => tab.get(key) ?? null, setItem: (key, value) => tab.set(key, value), removeItem: key => tab.delete(key),
    } };
    const issued = { ...session, token: 'web-example' };
    const app = openApp(tab, async (path, init) => {
      if (path.endsWith('/start')) {
        assert.equal(JSON.parse(init.body).platform, 'web');
        assert.equal(JSON.parse(init.body).provider, provider);
        return Response.json({ url: destination });
      }
      assert.equal(init.headers['X-Malddokmu-Browser'], '1');
      if (path.endsWith('/complete')) assert.equal(JSON.parse(init.body).verifier, JSON.parse(tab.get(pendingKey)).verifier);
      else assert.equal(path, '/api/auth/session');
      return Response.json(issued);
    }, [], { browser });
    await app.signIn(provider);
    assert.equal(navigated, destination);
    await app.finishBrowserLogin('web-ticket');
    assert.equal(app.currentSession().token, issued.token);
    assert.equal(tab.has(pendingKey), false);
    tab.clear();
    await app.restoreSession();
    assert.equal(JSON.parse(tab.get(sessionKey)).token, issued.token);
  }
});

test('휴대폰에서 카카오 추가 동의는 로그인한 회원으로 브라우저를 열고 돌아온 티켓을 교환한다', async () => {
  for (const platform of ['ios', 'android']) {
    const before = { ...session, user: { ...session.user, provider: 'kakao', freeTurnLimit: 20 } };
    const after = { ...before, user: { ...before.user, freeTurnLimit: 30 } };
    const storage = new Map([[sessionKey, JSON.stringify(before)], [guestKey, guestToken]]);
    const authorize = 'https://kauth.kakao.com/oauth/authorize?scope=birthyear,birthday';
    let asked = false;
    const app = openApp(storage, async (path, init) => {
      if (path.endsWith('/session')) return Response.json({ user: before.user, guestToken });
      if (path.endsWith('/start')) {
        assert.equal(init.headers.Authorization, 'Bearer ' + before.token);
        assert.equal(JSON.parse(init.body).seniorConsent, true);
        return Response.json({ url: authorize });
      }
      assert.equal(path, '/api/auth/complete');
      assert.equal(JSON.parse(init.body).ticket, 'server-ticket');
      return mobileLoginResponse(after);
    }, [], { platform, openAuthSessionAsync: async (url, destination) => {
      assert.equal(url, authorize);
      assert.equal(destination, 'malddokmu://auth');
      asked = true;
      return { type: 'success', url: destination + '?ticket=server-ticket' };
    } });
    await app.restoreSession();
    await app.signIn('kakao', before.user.id);
    assert.equal(asked, true);
    assert.equal(app.currentSession().user.freeTurnLimit, 30);
    assert.equal(storage.has(pendingKey), false);
    assert.equal(storage.get(guestKey), guestToken);
  }
});

const nextSession = { ...session, token: 'next-session', user: { ...session.user, id: 'next-member' } };
function gate() {
  let release;
  const promise = new Promise(resolve => { release = resolve; });
  return { promise, release };
}

test('다른 회원이 로그인하면 이전 세션의 늦은 복원 성공·만료·연결 오류를 무시한다', async () => {
  for (const status of [200, 401, 503]) {
    const storage = new Map([[sessionKey, JSON.stringify(session)], [pendingKey, JSON.stringify({ verifier: 'example-verifier' })]]);
    const started = gate(), reply = gate();
    const app = openApp(storage, async path => {
      if (path === '/api/auth/complete') return mobileLoginResponse(nextSession);
      started.release();
      await reply.promise;
      return Response.json({ user: session.user, guestToken: 'stale-credential' }, { status });
    });
    const restoring = app.restoreSession();
    await started.promise;
    await app.finishBrowserLogin('next-ticket');
    reply.release();
    await restoring;
    assert.equal(storage.get(guestKey), guestToken);
    assert.equal(app.currentSession()?.token, nextSession.token);
    assert.deepEqual(JSON.parse(storage.get(sessionKey)), nextSession);
  }
});

test('기기 저장이 늦어져도 최신 로그인이 마지막에 저장되고 만료된 토큰은 되살아나지 않는다', async () => {
  for (const next of ['login', 'expire']) {
    const storage = new Map([[sessionKey, JSON.stringify(session)], [pendingKey, JSON.stringify({ verifier: 'example-verifier' })]]);
    const started = gate(), finishWrite = gate(), issued = gate();
    let hold = false;
    const app = openApp(storage, async path => {
      if (path === '/api/auth/complete') {
        issued.release();
        return mobileLoginResponse(nextSession);
      }
      return Response.json({ user: session.user, guestToken });
    }, [], {
      async setItemAsync(key, value) {
        if (hold && key === sessionKey && JSON.parse(value).token === session.token) {
          started.release();
          await finishWrite.promise;
        }
        storage.set(key, value);
      },
    });
    await app.restoreSession();
    hold = true;
    const restore = app.restoreSession();
    await started.promise;
    let login;
    if (next === 'login') {
      login = app.finishBrowserLogin('next-ticket');
      await issued.promise;
      await new Promise(resolve => setImmediate(resolve));
    } else app.invalidateSession('Bearer ' + session.token);
    finishWrite.release();
    await Promise.all([restore, login]);
    assert.equal(app.currentSession()?.token, next === 'login' ? nextSession.token : undefined);
    assert.deepEqual(JSON.parse(storage.get(sessionKey) ?? 'null'), next === 'login' ? nextSession : null);
  }
});

test('앱 시작과 현재 화면이 모두 로그아웃 상태여도 그 사이 끝난 로그인을 되돌리지 않는다', async () => {
  const storage = new Map([[sessionKey, JSON.stringify(session)], [pendingKey, JSON.stringify({ verifier: 'example-verifier' })]]);
  const started = gate(), reply = gate();
  const app = openApp(storage, async (path, init) => {
    if (path === '/api/auth/complete') return mobileLoginResponse(nextSession);
    if (init.method === 'POST') return Response.json({ ok: true });
    started.release();
    await reply.promise;
    return Response.json({ user: session.user, guestToken });
  });
  const restoring = app.restoreSession();
  await started.promise;
  await app.finishBrowserLogin('next-ticket');
  await app.signOut();
  reply.release();
  await restoring;
  assert.equal(app.currentSession(), null);
  assert.equal(storage.has(sessionKey), false);
});

test('이전 로그아웃·탈퇴가 늦게 끝나도 다음 회원의 로그인과 기기 기록을 보존한다', async () => {
  for (const operation of ['signOut', 'closeAccount']) {
    const storage = new Map([[sessionKey, JSON.stringify(session)], [pendingKey, JSON.stringify({ verifier: 'example-verifier' })]]);
    const started = gate(), reply = gate(), cleaned = [];
    const app = openApp(storage, async (path, init) => {
      if (path === '/api/auth/complete') return mobileLoginResponse(nextSession);
      if (!init.method) return Response.json({ user: session.user, guestToken });
      assert.equal(init.headers.Authorization, 'Bearer ' + session.token);
      started.release();
      await reply.promise;
      return Response.json({ ok: true });
    }, cleaned);
    await app.restoreSession();
    const leaving = app[operation]();
    await started.promise;
    await app.finishBrowserLogin('next-ticket');
    assert.equal(app.getPendingDeletion(), undefined);
    reply.release();
    await leaving;
    assert.equal(app.currentSession()?.token, nextSession.token);
    assert.deepEqual(JSON.parse(storage.get(sessionKey)), nextSession);
    assert.deepEqual(cleaned, operation === 'closeAccount' ? [['history', session.user.id], ['conversation', session.user.id]] : []);
  }
});

test('Android 브라우저가 먼저 닫히고 앱이 재시작돼도 같은 복귀 티켓을 한 번만 교환한다', async () => {
  const storage = new Map();
  const first = openApp(storage, async () => Response.json({ url: 'https://example.test/login' }));
  await first.signIn('apple');
  assert.ok(storage.has(pendingKey));
  let exchanges = 0;
  const reopened = openApp(storage, async (path, init) => {
    exchanges++;
    assert.equal(path, '/api/auth/complete');
    assert.deepEqual(JSON.parse(init.body), { ticket: 'example-ticket', verifier: '00'.repeat(32) });
    return mobileLoginResponse(session);
  });
  await Promise.all([reopened.finishBrowserLogin('example-ticket'), reopened.finishBrowserLogin('example-ticket')]);
  await reopened.finishBrowserLogin('example-ticket');
  assert.equal(exchanges, 1);
  assert.deepEqual(JSON.parse(storage.get(sessionKey)), session);
  assert.equal(storage.has(pendingKey), false);
});

test('연결이 끊긴 복귀 티켓은 다시 시도할 수 있고 명시적 취소는 요청을 지운다', async () => {
  const storage = new Map([[pendingKey, JSON.stringify({ verifier: 'example-verifier' })]]);
  let offline = true;
  const app = openApp(storage, async () => {
    if (offline) throw new Error('offline');
    return mobileLoginResponse(session);
  });
  await assert.rejects(app.finishBrowserLogin('example-ticket'), error =>
    error instanceof app.RetryableAuthError && /연결/.test(error.message));
  assert.ok(storage.has(pendingKey));
  offline = false;
  await app.finishBrowserLogin('example-ticket');
  storage.set(pendingKey, '{"verifier":"a-new-attempt"}');
  await app.finishBrowserLogin(null);
  assert.equal(storage.has(pendingKey), false);
});

test('일시적인 서버 장애만 같은 티켓으로 다시 확인할 수 있다', async () => {
  for (const status of [401, 409, 408, 429, 502, 503]) {
    const storage = new Map([[pendingKey, JSON.stringify({ verifier: 'qa-verifier' })]]);
    let attempts = 0;
    const app = openApp(storage, () => {
      attempts++;
      return attempts === 1 ? Response.json({ error: '테스트 응답' }, { status }) : mobileLoginResponse(session);
    });
    const retryable = [408, 429, 502, 503].includes(status);
    await assert.rejects(app.finishBrowserLogin('qa-ticket'), error =>
      error.message === '테스트 응답' && (error instanceof app.RetryableAuthError) === retryable);
    if (retryable) {
      await app.finishBrowserLogin('qa-ticket');
      assert.deepEqual(JSON.parse(storage.get(sessionKey)), session);
      assert.equal(attempts, 2);
    }
  }
});

test('손상되었거나 만료 시간이 없는 저장 세션 때문에 다음 앱 시작이 막히지 않는다', async () => {
  for (const saved of ['null', '{}', JSON.stringify({ token: 'example', user: session.user })]) {
    const storage = new Map([[sessionKey, saved]]);
    const app = openApp(storage, () => assert.fail('유효하지 않은 세션을 전송했습니다.'));
    await app.restoreSession();
    assert.equal(storage.has(sessionKey), false);
  }
});

test('탈퇴 확인 즉시 대화 화면을 잠그고 네트워크 중단 후 같은 계정의 삭제만 이어간다', async () => {
  const storage = new Map([[sessionKey, JSON.stringify(session)]]);
  const cleaned = [];
  let failRequest;
  let notifyStarted;
  const started = new Promise(resolve => { notifyStarted = resolve; });
  let requests = 0;
  const app = openApp(storage, async (_path, init) => {
    if (init.method !== 'DELETE') return Response.json({ user: session.user, guestToken });
    requests++;
    notifyStarted();
    return new Promise((_resolve, reject) => { failRequest = reject; });
  }, cleaned);
  await app.restoreSession();
  const deletion = app.closeAccount();
  await started;
  assert.equal(app.currentSession().user.deleting, true);
  assert.equal(app.closeAccount(), deletion);
  failRequest(new Error('offline'));
  await assert.rejects(deletion, /연결/);
  assert.equal(requests, 1);
  assert.equal(app.getPendingDeletion(), undefined);
  assert.equal(JSON.parse(storage.get(sessionKey)).user.deleting, true);
  assert.deepEqual(cleaned, []);
  const reopened = openApp(storage, async (_path, init) => {
    assert.equal(init.method, 'DELETE');
    assert.equal(init.headers.Authorization, 'Bearer ' + session.token);
    return Response.json({ ok: true });
  }, cleaned);
  await reopened.restoreSession();
  assert.equal(reopened.currentSession().user.deleting, true);
  await reopened.closeAccount();
  assert.equal(storage.has(sessionKey), false);
  assert.equal(reopened.currentSession(), null);
  assert.deepEqual(cleaned, [['history', session.user.id], ['conversation', session.user.id]]);
});

test('iOS와 Android 손님은 동시에 입장해도 한 번만 발급받고 재시작 뒤 같은 자격을 쓴다', async () => {
  for (const platform of ['ios', 'android']) {
    const storage = new Map();
    let issues = 0;
    const app = openApp(storage, async (path, init) => {
      issues++;
      assert.equal(path, '/api/trial/guest');
      assert.equal(init.method, 'POST');
      assert.deepEqual({ ...init.headers }, { 'X-Malddokmu-Guest': 'native', 'X-Malddokmu-Quota': 'after-turn', 'X-Malddokmu-Sync': 'prepared' });
      return Response.json({ guestToken });
    }, [], { platform });
    await Promise.all([app.guest.prepareDeviceGuest(), app.guest.prepareDeviceGuest()]);
    assert.equal(issues, 1);
    assert.equal(storage.get(guestKey), guestToken);
    const restarted = openApp(storage, () => assert.fail('저장된 자격을 다시 발급했습니다.'), [], { platform });
    await restarted.guest.prepareDeviceGuest();
    assert.equal(restarted.guest.deviceGuestHeaders()['X-Malddokmu-Guest-Token'], guestToken);
  }
});

test('iOS·Android 소셜 로그인은 기존 기기 체험을 보내며 첫 로그인은 별도 발급 요청이 없다', async () => {
  for (const platform of ['ios', 'android']) {
    for (const provider of ['kakao', 'apple', 'google']) {
      for (const hasGuest of [true, false]) {
        const storage = new Map(hasGuest ? [[guestKey, guestToken]] : []);
        const requests = [];
        const app = openApp(storage, async (path, init) => {
          requests.push(path);
          if (path === '/api/auth/start') return Response.json({ state: 'test-state', nonce: 'test-nonce', url: 'https://example.test/login' });
          assert.equal(path, '/api/auth/complete');
          assert.equal(init.headers['X-Malddokmu-Guest'], 'native');
          assert.equal(init.headers['X-Malddokmu-Guest-Token'], hasGuest ? guestToken : undefined);
          return mobileLoginResponse(session);
        }, [], { platform, openAuthSessionAsync: async (url, returnUrl) => {
          assert.equal(url, 'https://example.test/login');
          assert.equal(returnUrl, 'malddokmu://auth');
          return { type: 'success', url: returnUrl + '?ticket=test-callback' };
        } });
        await app.signIn(provider);
        assert.deepEqual(requests, ['/api/auth/start', '/api/auth/complete']);
        assert.equal(storage.get(guestKey), guestToken);
        assert.deepEqual(JSON.parse(storage.get(sessionKey)), session);
        assert.equal(app.currentSession().user.id, session.user.id);
        assert.equal(app.currentSession().guestToken, undefined);
      }
    }
  }
});

test('첫 로그인 저장이 끝나기 전에는 회원 상태를 공개하거나 다른 손님 자격을 발급하지 않는다', async () => {
  const storage = new Map([[pendingKey, JSON.stringify({ verifier: 'verifier' })]]);
  const writing = gate(), releaseWrite = gate();
  const app = openApp(storage, async path => {
    assert.equal(path, '/api/auth/complete');
    return mobileLoginResponse(session);
  }, [], { async setItemAsync(key, value) {
    if (key === guestKey) { writing.release(); await releaseWrite.promise; }
    storage.set(key, value);
  } });
  const loggingIn = app.finishBrowserLogin('ticket');
  await writing.promise;
  const openingGuest = app.guest.prepareDeviceGuest();
  assert.equal(app.currentSession(), null);
  assert.equal(storage.has(sessionKey), false);
  releaseWrite.release();
  await Promise.all([loggingIn, openingGuest]);
  assert.equal(storage.get(guestKey), guestToken);
  assert.equal(app.currentSession().user.id, session.user.id);
});

test('401 후에는 기존 자격을 제시해 복구하고 로그아웃이나 회원 탈퇴도 설치 자격은 유지한다', async () => {
  for (const operation of ['signOut', 'closeAccount']) {
    const storage = new Map([[sessionKey, JSON.stringify(session)], [guestKey, 'old-token']]);
    let checked = 0;
    const app = openApp(storage, async (path, init) => {
      if (path === '/api/trial/guest') {
        checked++;
        assert.equal(init.headers['X-Malddokmu-Guest-Token'], 'old-token');
        return Response.json({ guestToken });
      }
      assert.equal(path, '/api/auth/session');
      return Response.json(init.method ? { ok: true } : { user: session.user });
    });
    await app.guest.prepareDeviceGuest();
    app.guest.clearCachedDeviceGuest();
    await app.guest.prepareDeviceGuest();
    await app.restoreSession();
    await app[operation]();
    assert.equal(checked, 1);
    assert.equal(storage.has(sessionKey), false);
    assert.equal(storage.get(guestKey), guestToken);
  }
});

test('첫 자격 발급 실패는 다음 시도를 허용하며 자격이 빠진 첫 로그인은 회원 상태를 게시하지 않는다', async () => {
  const storage = new Map([[pendingKey, JSON.stringify({ verifier: 'verifier' })]]);
  let attempts = 0;
  const app = openApp(storage, async path => {
    if (path === '/api/auth/complete') return Response.json(session);
    if (++attempts === 1) return new Response(null, { status: 503 });
    return Response.json({ guestToken });
  });
  await assert.rejects(app.finishBrowserLogin('ticket'), /기기 체험/);
  assert.equal(app.currentSession(), null);
  await assert.rejects(app.guest.prepareDeviceGuest(), /손님 대화/);
  await app.guest.prepareDeviceGuest();
  assert.equal(storage.get(guestKey), guestToken);
});

test('이미 로그인한 이전 앱의 세션 복원은 기기 체험을 한 번에 연결하고 로그아웃 뒤에도 보존한다', async () => {
  for (const existing of [false, true]) {
    const storage = new Map([[sessionKey, JSON.stringify(session)]]);
    if (existing) storage.set(guestKey, guestToken);
    const app = openApp(storage, async (path, init) => {
      assert.equal(path, '/api/auth/session');
      if (init.method === 'POST') return Response.json({ ok: true });
      assert.equal(init.headers.Authorization, 'Bearer ' + session.token);
      assert.equal(init.headers['X-Malddokmu-Guest'], 'native');
      assert.equal(init.headers['X-Malddokmu-Guest-Token'], existing ? guestToken : undefined);
      return Response.json({ user: session.user, guestToken });
    });
    await app.restoreSession();
    assert.equal(storage.get(guestKey), guestToken);
    assert.equal(app.currentSession().user.id, session.user.id);
    await app.signOut();
    const reopened = openApp(storage, () => assert.fail('새 체험을 다시 발급했습니다.'));
    await reopened.guest.prepareDeviceGuest();
    assert.equal(reopened.guest.deviceGuestHeaders()['X-Malddokmu-Guest-Token'], guestToken);
  }
});

test('만료되거나 연결되지 않은 이전 회원 세션은 기기 체험을 새로 발급하지 않는다', async () => {
  for (const status of [401, 503]) {
    const storage = new Map([[sessionKey, JSON.stringify(session)]]);
    const app = openApp(storage, async () => Response.json({ guestToken: 'ignore-on-failure' }, { status }));
    if (status === 401) await app.restoreSession();
    else await assert.rejects(app.restoreSession(), /확인하지 못했어요/);
    assert.equal(storage.has(guestKey), false);
    assert.equal(storage.has(sessionKey), status === 503);
    assert.equal(app.currentSession(), null);
  }
});
