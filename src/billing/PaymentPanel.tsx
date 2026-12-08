import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, View } from 'react-native';
import { KoreanText as Text } from '../KoreanText';
import { styles } from '../styles';
import { getPaymentStatus, openCheckout, supportsKakaoPay, type PaymentStatus } from './client';

type Props = { memberId: string; onContinue: () => void };

export function PaymentPanel({ memberId, onContinue }: Props) {
  const [status, setStatus] = useState<PaymentStatus>();
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const checkout = useRef(false);
  const revision = useRef(0);

  const refresh = useCallback(() => {
    const request = ++revision.current;
    return getPaymentStatus(memberId).then(result => {
      if (request === revision.current) { setStatus(result); setNotice(''); }
    }, error => {
      if (request !== revision.current) return;
      setStatus(undefined);
      setNotice(error instanceof Error ? error.message : '결제 상태를 확인하지 못했어요.');
    });
  }, [memberId]);

  useEffect(() => {
    const sequence = revision;
    void refresh();
    const wake = AppState.addEventListener('change', state => { if (state === 'active') void refresh(); });
    return () => { sequence.current++; wake.remove(); };
  }, [refresh]);

  async function purchase() {
    if (!status || checkout.current) return;
    checkout.current = true;
    setBusy(true);
    try {
      // 직전 요청의 응답을 잃은 경우에도 서버에 남은 같은 주문을 다시 사용한다.
      const latest = await getPaymentStatus(memberId);
      if (latest.orderId !== status.orderId || latest.state !== status.state) {
        setStatus(latest);
        setNotice('결제 상태가 바뀌었어요. 아래 내역을 확인해 주세요.');
        return;
      }
      await openCheckout(memberId, latest);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '결제창을 열지 못했어요.');
    } finally {
      checkout.current = false;
      setBusy(false);
    }
  }

  return <View style={{ gap: 12 }}>
    {status && <Text accessibilityLiveRegion="polite" style={styles.sectionHeading}>
      남은 대화 이용료 {Math.max(0, Math.floor(status.availableBudgetMilliKrw / 1000)).toLocaleString('ko-KR')}원
    </Text>}
    {status?.testPayment && status.state === 'paid' && <Text style={styles.caption}>최근 주문은 테스트 결제예요.</Text>}
    {status?.state === 'pending' && <Text style={styles.caption}>최근 주문의 결제가 아직 확인되지 않았어요.</Text>}
    {status?.state === 'failed' && <Text style={styles.caption}>최근 주문은 결제를 마치지 않았어요.</Text>}
    {!!status?.refunded && <Text style={styles.caption}>최근 주문에서 {status.refunded.toLocaleString('ko-KR')}원이 취소됐어요.</Text>}
    {supportsKakaoPay && <>
      <Text style={styles.caption}>한 번에 2,900원을 결제하면 대화 이용료 2,320원이 충전돼요. AI 대화와 캐릭터 음성을 쓴 만큼 차감돼요.</Text>
      <Pressable accessibilityRole="button" disabled={!status || busy} accessibilityState={{ disabled: !status || busy, busy }}
        style={styles.submit} onPress={() => void purchase()}>
        <Text style={styles.submitLabel}>{busy ? '결제창을 여는 중이에요' : '카카오페이로 2,900원 결제하기'}</Text>
      </Pressable>
    </>}
    {!supportsKakaoPay && <Text style={styles.caption}>이 앱에서는 현재 이용권 구매를 준비하고 있어요.</Text>}
    {!!notice && <Text accessibilityRole="alert" style={styles.notice}>{notice}</Text>}
    <Pressable accessibilityRole="button" onPress={() => void refresh()}><Text style={styles.sourceLink}>결제 상태 다시 확인</Text></Pressable>
    {!!status && status.availableBudgetMilliKrw > 0 && <Pressable accessibilityRole="button" style={styles.submit} onPress={onContinue}>
      <Text style={styles.submitLabel}>대화 계속하기</Text>
    </Pressable>}
  </View>;
}
