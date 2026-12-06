import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet } from 'react-native';
import { KoreanText as Text } from '../KoreanText';
import { SafeAreaView } from 'react-native-safe-area-context';
import { finishBrowserLogin, RetryableAuthError } from '../auth/client';
import { colors } from '../styles';

const loginRoute = Platform.OS === 'web' ? '/talk' : '/';

export default function AuthReturn() {
  const { ticket, cancelled, failed } = useLocalSearchParams<{ ticket?: string; cancelled?: string; failed?: string }>();
  const [exchangeFailure, setFailure] = useState<{ message: string; retryable: boolean }>();
  const failure = failed ? { message: '로그인을 완료하지 못했어요. 말똑무에서 다시 시도해 주세요.', retryable: false } : exchangeFailure;
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (Platform.OS === 'web') window.history.replaceState(window.history.state, '', '/auth');
    if (failed) {
      void finishBrowserLogin(null).catch(() => {});
      return;
    }
    if (!ticket && !cancelled) { router.replace(loginRoute); return; }
    let mounted = true;
    void finishBrowserLogin(ticket || null).then(
      () => { if (mounted) router.replace(loginRoute); },
      error => { if (mounted) setFailure({
        message: error instanceof Error ? error.message : '로그인을 다시 시작해 주세요.',
        retryable: !!ticket && error instanceof RetryableAuthError,
      }); },
    );
    return () => { mounted = false; };
  }, [cancelled, failed, ticket, attempt]);

  return <SafeAreaView style={styles.page}>
    <ScrollView contentContainerStyle={styles.content}>
      <Text accessibilityLiveRegion="polite" style={styles.message}>{failure?.message || '로그인을 확인하고 있어요…'}</Text>
      {failure?.retryable && <Pressable accessibilityRole="button" style={styles.retry} onPress={() => {
        setFailure(undefined);
        setAttempt(value => value + 1);
      }}><Text style={styles.retryLabel}>다시 확인하기</Text></Pressable>}
      {failure && <Pressable accessibilityRole="button" style={styles.back} onPress={() => router.replace(loginRoute)}>
        <Text style={styles.backLabel}>로그인으로 돌아가기</Text>
      </Pressable>}
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  content: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  message: { fontSize: 20, color: colors.ink, textAlign: 'center', marginBottom: 4 },
  retry: { minHeight: 48, justifyContent: 'center', borderRadius: 12, paddingHorizontal: 22, paddingVertical: 10, backgroundColor: colors.green },
  retryLabel: { fontSize: 18, fontWeight: '600', color: '#fff' },
  back: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 10 },
  backLabel: { fontSize: 18, color: colors.green },
});
