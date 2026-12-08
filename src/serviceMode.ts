// 베타가 기본값이다. 정식 기능은 앱과 API 서버를 함께 전환할 때만 연다.
export function isFreeBeta() {
  return process.env.EXPO_PUBLIC_SERVICE_EDITION !== 'standard';
}

export const trialEndedMessage = '베타 무료 체험을 모두 이용했어요. 함께 이야기해 주셔서 고마워요.';
