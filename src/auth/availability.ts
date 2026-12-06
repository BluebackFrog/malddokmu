export const appleLoginPendingLabel = 'Apple 로그인 준비 중';

export function isAppleLoginEnabled() {
  return process.env.EXPO_PUBLIC_APPLE_LOGIN_ENABLED === 'true';
}
