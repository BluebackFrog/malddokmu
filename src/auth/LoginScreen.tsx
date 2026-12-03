import * as AppleAuthentication from 'expo-apple-authentication';
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '../styles';
import { signIn } from './client';
import type { LoginProvider } from './types';

export function LoginScreen({ notice, onRetry }: { notice?: string; onRetry: () => void }) {
  const [pending, setPending] = useState<LoginProvider | null>(null);
  const [error, setError] = useState('');
  const [appleAvailable, setAppleAvailable] = useState(false);
  useEffect(() => { if (Platform.OS === 'ios') void AppleAuthentication.isAvailableAsync().then(setAppleAvailable, () => setAppleAvailable(false)); }, []);

  async function login(provider: LoginProvider) {
    if (pending) return;
    setPending(provider);
    setError('');
    try { await signIn(provider); }
    catch (error) { setError(error instanceof Error ? error.message : '로그인을 완료하지 못했어요. 다시 눌러 주세요.'); }
    finally { setPending(null); }
  }

  return (
    <SafeAreaView style={styles.page}>
      <ScrollView contentContainerStyle={styles.content} bounces={false}>
        <View style={styles.brand}>
          <Image source={require('../../assets/brand-grandparents.webp')} style={styles.grandparents} contentFit="contain" accessible={false} />
          <Text style={styles.logo} accessibilityRole="header" accessibilityLabel="말똑무">말<Text style={styles.accent}>똑</Text>무</Text>
          <Text style={styles.greeting}>오늘도 함께 이야기해요</Text>
        </View>
        <View style={styles.buttons}>
          <Pressable accessibilityRole="button" accessibilityLabel="카카오톡으로 로그인" disabled={!!pending}
            accessibilityState={{ disabled: !!pending }} onPress={() => void login('kakao')}
            style={({ pressed }) => [styles.button, styles.kakao, pressed && styles.pressed]}>
            <Svg width={25} height={25} viewBox="60 15 17 17" aria-hidden><Path d="M68.001 16.5225C64.4222 16.5225 61.5225 19.0037 61.5225 22.0641C61.5225 24.0312 62.7219 25.7596 64.5292 26.7423L63.9181 29.2113C63.8954 29.285 63.9132 29.364 63.9619 29.4184C63.9975 29.457 64.0461 29.478 64.0931 29.478C64.1337 29.478 64.1742 29.464 64.2082 29.4341L66.834 27.5144C67.2117 27.5723 67.6007 27.6039 67.9994 27.6039C71.5767 27.6039 74.478 25.1226 74.478 22.0623C74.478 19.002 71.5783 16.5225 68.001 16.5225Z" fill="#191919" /></Svg>
            <Text style={styles.kakaoText}>카카오톡으로 로그인</Text>
          </Pressable>
          {Platform.OS === 'ios' && appleAvailable ? (
            <View pointerEvents={pending ? 'none' : 'auto'} accessibilityElementsHidden={!!pending}>
              <AppleAuthentication.AppleAuthenticationButton buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
                buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE_OUTLINE} cornerRadius={12}
                style={styles.apple} onPress={() => void login('apple')} />
            </View>
          ) : (
            <Pressable accessibilityRole="button" accessibilityLabel="Apple로 로그인" disabled={!!pending}
              onPress={() => void login('apple')} style={({ pressed }) => [styles.button, styles.appleOther, pressed && styles.pressed]}>
              <Image source={require('../../assets/apple-login.png')} style={styles.appleArtwork} contentFit="contain" accessible={false} />
            </Pressable>
          )}
          {pending && <View style={styles.progress}><ActivityIndicator color={colors.green} /><Text style={styles.status}>로그인하고 있어요…</Text></View>}
          {!!(error || notice) && <Text accessibilityRole="alert" style={styles.error}>{error || notice}</Text>}
          {!!notice && <Pressable accessibilityRole="button" onPress={onRetry} style={styles.retry}><Text style={styles.status}>연결 다시 확인</Text></Pressable>}
          <Text style={styles.help}>처음 오셨다면 로그인 후 가입이 완료돼요.</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  content: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 28, gap: 56 },
  brand: { alignItems: 'center', gap: 12 },
  grandparents: { width: 166, height: 106 },
  logo: { color: colors.ink, fontSize: 48, fontWeight: '800', letterSpacing: -2 },
  accent: { color: colors.accent },
  greeting: { color: colors.green, fontSize: 22, textAlign: 'center', marginTop: 8 },
  buttons: { width: '100%', maxWidth: 380, gap: 14 },
  button: { minHeight: 56, padding: 12, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  kakao: { backgroundColor: '#FEE500', flexDirection: 'row', gap: 10 },
  kakaoText: { color: '#191919', fontWeight: '600', fontSize: 21, textAlign: 'center' },
  apple: { width: '100%', height: 56 },
  appleOther: { backgroundColor: '#fff', borderColor: '#30332e', borderWidth: 1, padding: 0, height: 56, overflow: 'hidden' },
  appleArtwork: { width: 328, height: 56 },
  pressed: { opacity: 0.72 },
  help: { color: '#62695e', fontSize: 16, lineHeight: 24, textAlign: 'center', marginTop: 6 },
  error: { color: '#984037', fontSize: 17, lineHeight: 25, textAlign: 'center' },
  retry: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  progress: { flexDirection: 'row', justifyContent: 'center', gap: 10, alignItems: 'center' },
  status: { color: colors.green, fontSize: 17 },
});
