import { useEffect, useState } from 'react';

import { ConversationScreen } from '../ConversationScreen';
import { loadConversation, type ConversationArchive } from '../conversationStorage';
import { StartupScreen } from '../StartupScreen';

const minimumLogoDurationMs = 900;
type Launch = { archive: ConversationArchive; readFailed: boolean };

export default function Home() {
  const [launch, setLaunch] = useState<Launch>();
  const [logoShown, setLogoShown] = useState(false);
  useEffect(() => {
    let mounted = true;
    const timer = setTimeout(() => setLogoShown(true), minimumLogoDurationMs);
    void loadConversation().then(
      archive => { if (mounted) setLaunch({ archive, readFailed: false }); },
      () => { if (mounted) setLaunch({ archive: { friend: 'hodam', chats: {} }, readFailed: true }); },
    );
    return () => {
      mounted = false;
      clearTimeout(timer);
    };
  }, []);

  if (!launch || !logoShown) return <StartupScreen />;
  return <ConversationScreen initialArchive={launch.archive} readFailed={launch.readFailed} />;
}
