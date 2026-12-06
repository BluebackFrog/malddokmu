import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { KoreanText as Text } from '../KoreanText';
import { colors } from '../styles';
import { closeAccount, signOut } from './client';
import type { Member } from './types';

export function AccountPanel({ user }: { user: Member }) {
  const [confirmDelete, setConfirmDelete] = useState(!!user.deleting);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(remove: boolean) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (remove) await closeAccount();
      else await signOut();
    } catch (error) { setError(error instanceof Error ? error.message : '처리하지 못했어요. 다시 시도해 주세요.'); }
    finally { setBusy(false); }
  }

  return <View style={styles.content}>
    <Text style={styles.name}>{user.name || '말똑무 회원'}</Text>
    <Text style={styles.description}>{user.provider === 'kakao' ? '카카오' : 'Apple'} 계정으로 로그인했어요.</Text>
    {confirmDelete ? <>
      <Text style={styles.description}>탈퇴하면 이 계정의 회원 정보와 서버에 저장된 대화가 삭제되고, 로그인 연결이 해제돼요. 삭제한 기록은 되돌릴 수 없어요.</Text>
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => void run(true)} style={styles.danger}>
        <Text style={styles.dangerText}>{user.deleting ? '탈퇴 계속하기' : '기록을 삭제하고 탈퇴하기'}</Text>
      </Pressable>
      {!user.deleting && <Pressable accessibilityRole="button" disabled={busy} onPress={() => setConfirmDelete(false)} style={styles.button}><Text style={styles.label}>돌아가기</Text></Pressable>}
    </> : <>
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => void run(false)} style={styles.button}><Text style={styles.label}>로그아웃</Text></Pressable>
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => setConfirmDelete(true)} style={styles.button}><Text style={styles.label}>회원 탈퇴</Text></Pressable>
    </>}
    <Text style={styles.description}>캐릭터 음성 제공 · 타입캐스트 (typecast.ai)</Text>
    {busy && <ActivityIndicator color={colors.green} />}
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
  </View>;
}

const styles = StyleSheet.create({
  content: { paddingVertical: 12, gap: 18 },
  name: { fontSize: 23, fontWeight: '600', color: colors.ink },
  description: { fontSize: 18, lineHeight: 28, color: colors.green },
  button: { borderWidth: 1, borderColor: colors.line, borderRadius: 12, padding: 16, alignItems: 'center' },
  label: { fontSize: 20, color: colors.ink },
  danger: { borderRadius: 12, padding: 16, backgroundColor: '#963f36', alignItems: 'center' },
  dangerText: { color: '#fff', fontSize: 19, fontWeight: '600' },
  error: { fontSize: 17, lineHeight: 25, color: '#963f36' },
});
