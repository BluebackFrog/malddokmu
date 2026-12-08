import { Redirect, router } from 'expo-router';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { restoreSession } from '../auth/client';
import { LoginScreen } from '../auth/LoginScreen';
import { getSession, subscribeSession } from '../auth/state';
import { StartupScreen } from '../StartupScreen';
import { ChatServiceError, prepareGuest } from '../chat';
import { ConversationHome } from '../ConversationHome';

export default function Guest() {
  return Platform.OS === 'web' ? <BrowserGuest /> : <MobileGuest />;
}

function MobileGuest() {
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

function BrowserGuest() {
  useEffect(() => {
    let mounted = true;
    async function checkSession() {
      try {
        await prepareGuest(true);
      } catch (error) {
        // 다른 탭에서 로그인했으면 회원 대화방으로 이동한다. 연결 오류는 다음 전송에서 안내한다.
        if (mounted && error instanceof ChatServiceError && error.code === 'member_session') router.replace('/member');
      }
    }
    void checkSession();
    window.addEventListener('focus', checkSession);
    return () => {
      mounted = false;
      window.removeEventListener('focus', checkSession);
    };
  }, []);

  return <ConversationHome />;
}
