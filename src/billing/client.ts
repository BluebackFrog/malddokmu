import { uuid } from 'expo';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';
import { getSession, invalidateSession, sessionHeaders } from '../auth/state';

export const supportsKakaoPay = Platform.OS === 'web'
  || (Platform.OS === 'android' && process.env.EXPO_PUBLIC_ANDROID_DISTRIBUTION === 'sideload');

export type PaymentStatus = {
  orderId: string | null; channel: 'web' | 'sideload' | null; state: 'pending' | 'paid' | 'failed' | null; createdAt: number | null;
  refunded: number; testPayment: boolean; availableBudgetMilliKrw: number;
};

async function paymentRequest<T>(path: string, memberId: string, body: Record<string, unknown>): Promise<T> {
  const auth = sessionHeaders(memberId);
  const response = await fetch('/api/billing/' + path, {
    method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(60000),
  });
  if (response.status === 401) invalidateSession(auth.Authorization);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '결제 서버에 연결하지 못했어요.');
  if (getSession()?.user.id !== memberId) throw new Error('계정이 바뀌었어요. 다시 확인해 주세요.');
  return data;
}

export function getPaymentStatus(memberId: string): Promise<PaymentStatus> {
  return paymentRequest('status', memberId, {});
}

export async function openCheckout(memberId: string, status: PaymentStatus): Promise<void> {
  if (!supportsKakaoPay) throw new Error('이 앱에서는 카카오페이를 이용할 수 없어요.');
  const channel = Platform.OS === 'web' ? 'web' : 'sideload';
  const reusable = status.channel === channel && status.state === 'pending' && status.createdAt && Date.now() - status.createdAt < 15 * 60000;
  const orderId = (reusable && status.orderId) || uuid.v4();
  const { pc, mobile } = await paymentRequest<{ pc: string; mobile: string }>('ready', memberId, { orderId });
  if (Platform.OS === 'web') {
    const mobileBrowser = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    window.location.assign(mobileBrowser ? mobile : pc);
  } else await WebBrowser.openBrowserAsync(mobile);
}
