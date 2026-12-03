import { lazy, Suspense, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { loadConversation, type ConversationArchive } from '../conversationStorage';
import { StartupScreen } from '../StartupScreen';
import type { Member } from './types';

// 로그인 화면은 캐릭터 엔진 없이 먼저 표시한다. 웹에서는 CanvasKit 준비 후 화면을 불러온다.
const ConversationScreen = lazy(async () => {
  if (Platform.OS === 'web') {
    const { LoadSkiaWeb } = await import('@shopify/react-native-skia/lib/module/web');
    await LoadSkiaWeb({ locateFile: () => '/canvaskit.wasm' });
  }
  const screen = await import('../ConversationScreen');
  return { default: screen.ConversationScreen };
});

// 회원이 바뀔 때 이 화면을 새로 마운트해 직전 계정의 기록과 진행 중 대화를 분리한다.
export function MemberHome({ user }: { user: Member }) {
  const [loaded, setLoaded] = useState<{ archive: ConversationArchive; readFailed: boolean }>();
  useEffect(() => {
    let mounted = true;
    void loadConversation(user.id).then(
      archive => { if (mounted) setLoaded({ archive, readFailed: false }); },
      () => { if (mounted) setLoaded({ archive: { friend: 'hodam', chats: {} }, readFailed: true }); },
    );
    return () => { mounted = false; };
  }, [user.id]);

  if (!loaded) return <StartupScreen />;
  return <Suspense fallback={<StartupScreen />}><ConversationScreen user={user} initialArchive={loaded.archive} readFailed={loaded.readFailed} /></Suspense>;
}
