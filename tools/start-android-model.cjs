const { spawnSync } = require('node:child_process');

// Android Studio gives the emulator this address for the host's loopback interface.
const result = spawnSync(process.execPath, [
  require.resolve('expo/bin/cli'), 'start', '--android', '--localhost', ...process.argv.slice(2),
], {
  stdio: 'inherit',
  env: {
    ...process.env,
    NODE_USE_SYSTEM_CA: process.env.NODE_USE_SYSTEM_CA ?? '1',
    EXPO_PUBLIC_LOCAL_MODEL_URL: process.env.EXPO_PUBLIC_LOCAL_MODEL_URL || 'http://10.0.2.2:8085/v1',
    EXPO_PUBLIC_LOCAL_MODEL_NAME: process.env.EXPO_PUBLIC_LOCAL_MODEL_NAME || 'malddokmu-local',
  },
});

if (result.error) console.error(result.error.message);
process.exitCode = result.status ?? 1;
