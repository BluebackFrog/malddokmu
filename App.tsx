import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ConversationScreen } from './src/ConversationScreen';
import type { FriendId } from './src/conversation';
import { loadPreferredFriend } from './src/preferredFriend';
import { colors, styles } from './src/styles';

export default function App() {
  const [initialFriend, setInitialFriend] = useState<FriendId | null>(null);
  useEffect(() => {
    let mounted = true;
    void loadPreferredFriend().then(friend => { if (mounted) setInitialFriend(friend); });
    return () => { mounted = false; };
  }, []);
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      {initialFriend ? <ConversationScreen initialFriend={initialFriend} /> :
        <View style={styles.loading}><ActivityIndicator accessibilityLabel="말동무 불러오는 중" color={colors.green} /></View>}
    </SafeAreaProvider>
  );
}
