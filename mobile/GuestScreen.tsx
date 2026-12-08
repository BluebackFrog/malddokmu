import { Redirect } from 'expo-router';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { LoginScreen } from '../src/auth/LoginScreen';
import { restoreSession } from '../src/auth/client';
import { getSession, subscribeSession } from '../src/auth/state';
import { prepareGuest } from '../src/chat';
import { ConversationHome } from '../src/ConversationHome';
import { StartupScreen } from '../src/StartupScreen';

export default function MobileGuest() {
  const session = useSyncExternalStore(subscribeSession, getSession, () => null);
  const [ready, setReady] = useState(false);
  const [notice, setNotice] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (getSession()) return;
    let mounted = true;
    void restoreSession().then(() => {
      if (!mounted) return;
      setReady(true);
      // 첫 입력과 겹치면 같은 기기 자격을 재사용한다. 실패는 전송 시 다시 시도하고 안내한다.
      if (!getSession()) void prepareGuest(true).catch(() => {});
    }, error => {
      if (mounted) setNotice(error instanceof Error ? error.message : '로그인 상태를 확인하지 못했어요.');
    });
    return () => { mounted = false; };
  }, [attempt]);
  if (session) return <Redirect href="/member" />;
  if (notice) return <LoginScreen notice={notice} onRetry={() => { setNotice(''); setAttempt(value => value + 1); }} />;
  if (!ready) return <StartupScreen />;
  return <ConversationHome />;
}
