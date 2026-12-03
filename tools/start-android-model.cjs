const { spawn } = require('node:child_process');
const { existsSync } = require('node:fs');
const { homedir } = require('node:os');
const path = require('node:path');

const address = process.env.EXPO_PUBLIC_LOCAL_MODEL_URL || 'http://127.0.0.1:8085/v1';
const url = new URL(address);
const expo = spawn(process.execPath, [
  require.resolve('expo/bin/cli'), 'start', '--android', '--localhost', ...process.argv.slice(2),
], {
  stdio: 'inherit',
  env: {
    ...process.env,
    NODE_USE_SYSTEM_CA: process.env.NODE_USE_SYSTEM_CA ?? '1',
    EXPO_PUBLIC_LOCAL_MODEL_URL: address,
    EXPO_PUBLIC_LOCAL_MODEL_NAME: process.env.EXPO_PUBLIC_LOCAL_MODEL_NAME || 'malddokmu-local',
  },
});

// LAN 접근 권한 없이도 앱에서 PC의 로컬 서버에 닿도록 에뮬레이터 포트를 연결한다.
let tunnel;
if (['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
  const port = 'tcp:' + (url.port || (url.protocol === 'https:' ? '443' : '80'));
  const adb = findAdb();
  const target = process.env.ANDROID_SERIAL ? ['-s', process.env.ANDROID_SERIAL] : ['-e'];
  tunnel = spawn(adb, [...target, 'wait-for-device', 'reverse', port, port], { stdio: 'inherit' });
  tunnel.once('error', error => failTunnel(error.message));
  tunnel.once('exit', code => { if (code) failTunnel(`adb exited with code ${code}`); });
}

function findAdb() {
  const binary = process.platform === 'win32' ? 'adb.exe' : 'adb';
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  if (sdk) return path.join(sdk, 'platform-tools', binary);

  const home = homedir();
  const defaults = {
    darwin: [path.join(home, 'Library', 'Android', 'sdk')],
    win32: [path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'Android', 'Sdk')],
    linux: [path.join(home, 'Android', 'Sdk'), path.join(home, 'Android', 'sdk')],
  };
  const locations = defaults[process.platform] || [];
  return locations.map(root => path.join(root, 'platform-tools', binary)).find(existsSync) || binary;
}

function failTunnel(reason) {
  console.error(`안드로이드 모델 포트를 연결하지 못했습니다. ${reason}`);
  process.exitCode = 1;
  expo.kill();
}

expo.once('error', error => {
  console.error(error.message);
  process.exitCode = 1;
});
expo.once('close', code => {
  tunnel?.kill();
  process.exitCode ??= code ?? 1;
});
