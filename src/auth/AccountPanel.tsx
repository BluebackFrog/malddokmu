import { isFreeBeta } from '../serviceMode';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { KoreanText as Text } from '../KoreanText';
import { SafeAreaView } from 'react-native-safe-area-context';
import { DataUseNotice } from '../DataUseNotice';
import { colors } from '../styles';
import { closeAccount, getPendingDeletion, signIn, signOut } from './client';
import { getSession } from './state';
import type { Member } from './types';

const providerNames: Record<Member['provider'], string> = { kakao: '카카오', apple: 'Apple', google: 'Google' };

export function PendingDeletionScreen({ user }: { user: Member }) {
  return <SafeAreaView style={styles.page}>
    <ScrollView contentContainerStyle={styles.pageContent}><AccountPanel user={user} /></ScrollView>
  </SafeAreaView>;
}

export function AccountPanel({ user, onSeniorEligible }: { user: Member; onSeniorEligible?: () => void }) {
  const [confirmDelete, setConfirmDelete] = useState(!!user.deleting);
  const [initialDeletion] = useState(getPendingDeletion);
  const [busy, setBusy] = useState(!!initialDeletion);
  const [error, setError] = useState('');
  const [showDataUse, setShowDataUse] = useState(false);

  // 탈퇴 확인 후 대화 화면이 닫혀도 같은 요청의 진행 상태와 오류를 이어서 표시한다.
  useEffect(() => {
    if (!initialDeletion) return;
    let mounted = true;
    void initialDeletion.catch(error => {
      if (mounted) setError(error instanceof Error ? error.message : '탈퇴를 마치지 못했어요. 다시 시도해 주세요.');
    }).finally(() => { if (mounted) setBusy(false); });
    return () => { mounted = false; };
  }, [initialDeletion]);

  async function run(action: 'delete' | 'logout' | 'seniorConsent') {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (action === 'delete') await closeAccount();
      else if (action === 'seniorConsent') {
        await signIn('kakao', user.id);
        const member = getSession()?.user;
        if (member?.id === user.id && member.freeTurnLimit === 30) onSeniorEligible?.();
      }
      else await signOut();
    } catch (error) { setError(error instanceof Error ? error.message : '처리하지 못했어요. 다시 시도해 주세요.'); }
    finally { setBusy(false); }
  }

  return <View style={styles.content}>
    <Text style={styles.name}>{user.name || '말똑무 회원'}</Text>
    <Text style={styles.description}>{providerNames[user.provider]} 계정으로 로그인했어요.</Text>
    {confirmDelete ? <>
      <Text style={styles.description}>{user.deleting
        ? busy ? '회원 정보와 대화 기록을 삭제하고 있어요.' : '탈퇴 요청을 아직 마치지 못했어요. 아래 버튼을 눌러 이어서 진행해 주세요.'
        : '탈퇴하면 이 계정의 회원 정보와 서버에 저장된 대화가 삭제되고, 로그인 연결이 해제돼요. 삭제한 기록은 되돌릴 수 없어요.'}</Text>
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => void run('delete')} style={styles.danger}>
        <Text style={styles.dangerText}>{user.deleting ? '탈퇴 계속하기' : '기록을 삭제하고 탈퇴하기'}</Text>
      </Pressable>
      {!user.deleting && <Pressable accessibilityRole="button" disabled={busy} onPress={() => setConfirmDelete(false)} style={styles.button}><Text style={styles.label}>돌아가기</Text></Pressable>}
    </> : <>
      {!isFreeBeta() && user.freeTurnLimit === 30 && <Text style={styles.description}>만 60세 이상 무료 대화 혜택이 적용됐어요.</Text>}
      {!isFreeBeta() && user.canRequestSeniorConsent && <Pressable accessibilityRole="button" disabled={busy}
        onPress={() => void run('seniorConsent')} style={styles.button}>
        <Text style={styles.label}>카카오로 만 60세 혜택 확인</Text>
      </Pressable>}
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: showDataUse }}
        onPress={() => setShowDataUse(value => !value)} style={styles.button}>
        <Text style={styles.label}>{showDataUse ? '개인정보 이용 안내 접기' : '개인정보 이용 안내'}</Text>
      </Pressable>
      {showDataUse && <DataUseNotice />}
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => void run('logout')} style={styles.button}><Text style={styles.label}>로그아웃</Text></Pressable>
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => setConfirmDelete(true)} style={styles.button}><Text style={styles.label}>회원 탈퇴</Text></Pressable>
    </>}
    <Text style={styles.description}>캐릭터 음성 제공 · 타입캐스트 (typecast.ai)</Text>
    {busy && <ActivityIndicator color={colors.green} />}
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
  </View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  pageContent: { width: '100%', maxWidth: 600, alignSelf: 'center', padding: 24 },
  content: { paddingVertical: 12, gap: 18 },
  name: { fontSize: 23, fontWeight: '600', color: colors.ink },
  description: { fontSize: 18, lineHeight: 28, color: colors.green },
  button: { borderWidth: 1, borderColor: colors.line, borderRadius: 12, padding: 16, alignItems: 'center' },
  label: { fontSize: 20, color: colors.ink },
  danger: { borderRadius: 12, padding: 16, backgroundColor: '#963f36', alignItems: 'center' },
  dangerText: { color: '#fff', fontSize: 19, fontWeight: '600' },
  error: { fontSize: 17, lineHeight: 25, color: '#963f36' },
});
