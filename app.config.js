module.exports = ({ config }) => {
  const nativeKey = process.env.EXPO_PUBLIC_KAKAO_NATIVE_APP_KEY?.trim();
  const origin = process.env.MALDDOKMU_SIMULATOR_PREVIEW === '1'
    ? 'http://127.0.0.1:8091' : process.env.AUTH_PUBLIC_URL?.trim();
  const plugins = config.plugins.map(plugin => plugin === 'expo-router' && origin ? [plugin, { origin }] : plugin);
  plugins.push('expo-secure-store', 'expo-apple-authentication', 'expo-web-browser');
  plugins.push(['expo-build-properties', { android: { extraMavenRepos: ['https://devrepo.kakao.com/nexus/content/groups/public/'] } }]);
  if (nativeKey) plugins.push(['@react-native-seoul/kakao-login', { kakaoAppKey: nativeKey }]);
  return {
    ...config,
    ios: { ...config.ios, usesAppleSignIn: true },
    android: { ...config.android, package: 'com.malddokmu.app' },
    plugins,
  };
};
