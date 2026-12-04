module.exports = ({ config }) => {
  const nativeKey = process.env.EXPO_PUBLIC_KAKAO_NATIVE_APP_KEY?.trim();
  const origin = process.env.MALDDOKMU_SIMULATOR_PREVIEW === '1'
    ? 'http://127.0.0.1:8091' : process.env.AUTH_PUBLIC_URL?.trim();
  if (process.env.EAS_BUILD_PROFILE === 'production') {
    let url;
    try { url = new URL(origin); } catch { /* 주소가 없는 경우도 같은 설정 안내를 사용한다. */ }
    if (url?.protocol !== 'https:' || url.username || url.password) {
      throw new Error('배포 빌드의 AUTH_PUBLIC_URL에 운영 API 서버의 HTTPS 주소를 설정해 주세요.');
    }
  }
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
