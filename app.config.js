// 로컬 시뮬레이터의 배포용 미리보기에는 같은 Mac에서 실행 중인 API 서버를 연결한다.
module.exports = ({ config }) => {
  if (process.env.MALDDOKMU_SIMULATOR_PREVIEW !== '1') return config;
  return {
    ...config,
    plugins: config.plugins.map(plugin => plugin === 'expo-router'
      ? [plugin, { origin: 'http://127.0.0.1:8091' }]
      : plugin),
  };
};
