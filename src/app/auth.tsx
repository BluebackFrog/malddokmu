import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { KoreanText as Text } from '../KoreanText';
import { finishBrowserLogin } from '../auth/client';
import { colors } from '../styles';

export default function AuthReturn() {
  const [error, setError] = useState('');
  useEffect(() => {
    if (Platform.OS !== 'web') { router.replace('/'); return; }
    const url = window.location.href;
    window.history.replaceState(null, '', '/auth');
    void finishBrowserLogin(url).then(() => router.replace('/member'), error => setError(error.message));
  }, []);
  return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: colors.paper }}>
    <Text style={{ fontSize: 20, color: colors.ink }}>{error || '로그인을 확인하고 있어요…'}</Text>
    {!!error && <Pressable onPress={() => router.replace(Platform.OS === 'web' ? '/member' : '/')} style={{ padding: 20 }}><Text>로그인으로 돌아가기</Text></Pressable>}
  </View>;
}
