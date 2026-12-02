import { FlatList, StyleSheet, Text, View } from 'react-native';

import { colors } from './styles';

type Exchange = { sent: string; reply: string };
type HistoryProps = { exchanges: readonly Exchange[]; friendName: string };

function Message({ sender, text, mine }: { sender: string; text: string; mine?: boolean }) {
  return (
    <View accessible accessibilityLabel={sender + '. ' + text}
      style={[styles.message, mine ? styles.mine : styles.theirs]}>
      <Text style={styles.sender}>{sender}</Text>
      <Text style={styles.body}>{text}</Text>
    </View>
  );
}

export function ConversationHistory({ exchanges, friendName }: HistoryProps) {
  return (
    <FlatList
      style={styles.list}
      contentContainerStyle={styles.content}
      data={[...exchanges].reverse()}
      keyExtractor={(_, index) => String(exchanges.length - 1 - index)}
      renderItem={({ item }) => (
        <View style={styles.exchange}>
          <Message sender="나" text={item.sent} mine />
          <Message sender={friendName} text={item.reply} />
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  list: { flexGrow: 0, flexShrink: 1 },
  content: { paddingVertical: 4 },
  exchange: { gap: 6, paddingBottom: 18 },
  message: { maxWidth: '96%', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9, gap: 2 },
  mine: { alignSelf: 'flex-end', backgroundColor: '#e6ecd7' },
  theirs: { alignSelf: 'flex-start', backgroundColor: '#f3ecdf' },
  sender: { color: colors.green, fontSize: 15, fontWeight: '700' },
  body: { color: colors.ink, fontSize: 18, lineHeight: 27 },
});
