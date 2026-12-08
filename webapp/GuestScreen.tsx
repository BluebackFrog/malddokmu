import { router } from 'expo-router';
import { useEffect } from 'react';
import { ChatServiceError, prepareGuest } from '../src/chat';
import { ConversationHome } from '../src/ConversationHome';

export default function BrowserGuest() {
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
