import { lazy, Suspense, useEffect, useState } from 'react';
import { defaultFriend } from './companionProfiles';
import { loadConversation, webGuestId, type ConversationArchive } from './conversationStorage';
import { StartupScreen } from './StartupScreen';
import type { Member } from './auth/types';

// 로그인한 뒤 대화 화면을 불러온다.
const ConversationScreen = lazy(async () => {
  const screen = await import('./ConversationScreen');
  return { default: screen.ConversationScreen };
});

function initialVolume(userId: string, initial: ConversationArchive) {
  if (initial.speechVolume !== undefined) return initial.speechVolume;
  if (typeof document !== 'undefined') {
    try {
      const old = window.localStorage.getItem('malddokmu.web.volume.' + userId);
      const value = Number(old);
      if (old !== null && Number.isFinite(value) && value >= 0 && value <= 1) return value;
    } catch { /* Local storage can be unavailable in a private browser. */ }
  }
  return 1;
}

// 회원이 바뀔 때 이 화면을 새로 마운트해 직전 계정의 기록과 진행 중 대화를 분리한다.
export function ConversationHome({ user }: { user?: Member }) {
  const archiveId = user?.id ?? webGuestId;
  const [loaded, setLoaded] = useState<{ archive: ConversationArchive; readFailed: boolean }>();
  useEffect(() => {
    let mounted = true;
    void loadConversation(archiveId).then(
      archive => { if (mounted) setLoaded({ archive: { ...archive, speechVolume: initialVolume(archiveId, archive) }, readFailed: false }); },
      () => { if (mounted) setLoaded({ archive: { friend: defaultFriend, chats: {} }, readFailed: true }); },
    );
    return () => { mounted = false; };
  }, [archiveId]);

  if (!loaded) return <StartupScreen />;
  return <Suspense fallback={<StartupScreen />}><ConversationScreen user={user} initialArchive={loaded.archive} readFailed={loaded.readFailed} /></Suspense>;
}
