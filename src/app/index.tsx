import { useEffect, useState, useSyncExternalStore } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AccountPanel } from '../auth/AccountPanel';
import { restoreSession } from '../auth/client';
import { LoginScreen } from '../auth/LoginScreen';
import { getSession, subscribeSession } from '../auth/state';
import { ConversationHome } from '../ConversationHome';
import { StartupScreen } from '../StartupScreen';
import { colors } from '../styles';

export default function Home() {
  const session = useSyncExternalStore(subscribeSession, getSession, () => null);
  const [ready, setReady] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let mounted = true;
    const logo = new Promise(resolve => setTimeout(resolve, 900));
    void Promise.all([restoreSession(), logo]).catch(error => {
      if (mounted) setNotice(error instanceof Error ? error.message : '로그인 상태를 확인하지 못했어요.');
    }).finally(() => { if (mounted) setReady(true); });
    return () => { mounted = false; };
  }, [attempt]);

  function retry() {
    setReady(false);
    setNotice('');
    setAttempt(value => value + 1);
  }

  if (!ready) return <StartupScreen />;
  if (!session) return <LoginScreen notice={notice} onRetry={retry} />;
  if (session.user.deleting) return <SafeAreaView style={{ flex: 1, padding: 24, backgroundColor: colors.paper }}><AccountPanel user={session.user} /></SafeAreaView>;
  return <ConversationHome key={session.user.id} user={session.user} />;
}
