import * as Linking from 'expo-linking';
import { Alert, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { KoreanText as Text } from './KoreanText';

import { companionProfiles } from './companionProfiles';
import type { FriendId, Topic } from './conversation';
import { historyLimit, type ConversationArchive, type StoredExchange } from './conversationStorage';
import { healthSources } from './healthEducation';
import { colors } from './styles';
import { ReplyPending } from './ReplyPending';

type HistoryProps = {
  archive: ConversationArchive;
  friend: FriendId;
  topic: Topic;
  pending?: { topic: Topic; sent: string; id?: string };
};

function Message({ sender, text, mine }: { sender: string; text: string; mine?: boolean }) {
  return (
    <View accessible accessibilityLabel={`${sender}. ${text}`} style={[styles.message, mine ? styles.mine : styles.theirs]}>
      <Text style={styles.sender}>{sender}</Text>
      <Text style={styles.body}>{text}</Text>
    </View>
  );
}

export function SourceLinks({ exchange }: { exchange: Pick<StoredExchange, 'sources' | 'healthSource'> }) {
  const titlesByUrl = new Map(exchange.sources?.map(({ url, title }) => [url, title]));
  if (exchange.healthSource) {
    const { title, url } = healthSources[exchange.healthSource];
    titlesByUrl.set(url, title);
  }
  return Array.from(titlesByUrl, ([url, title]) => (
    <Pressable key={url} accessibilityRole="link" accessibilityLabel={`출처 보기, ${title}`}
      onPress={() => Linking.openURL(url).catch(() => Alert.alert('출처를 열 수 없어요', '인터넷 연결을 확인해 주세요.'))}
      style={({ pressed }) => [styles.source, pressed && styles.pressed]}>
      <Text style={styles.sourceLabel}>출처 보기 · {title}</Text>
    </Pressable>
  ));
}

export function ConversationHistory({ archive, friend, topic, pending }: HistoryProps) {
  const friendName = companionProfiles[friend].name;
  const exchanges = archive.chats[`${friend}/${topic}`] ?? [];
  const waiting = pending?.topic === topic && !exchanges.some(item => item.id === pending.id);
  if (!exchanges.length && !waiting) {
    return <Text style={styles.note}>{friendName}와 함께한 {topic} 기록이 아직 없어요.</Text>;
  }
  return (
    <FlatList key={`${friend}/${topic}`} style={styles.list} data={[...exchanges].reverse()} keyExtractor={item => item.id}
      maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 2 }}
      ListHeaderComponent={waiting ? (
        <View style={styles.exchange}>
          <Message sender="나" text={pending.sent} mine />
          <ReplyPending name={friendName} />
        </View>
      ) : undefined}
      ListFooterComponent={exchanges.length >= historyLimit ? <Text style={styles.note}>이 주제의 대화는 최근 {historyLimit}번까지 남아요.</Text> : undefined}
      renderItem={({ item }) => (
        <View style={styles.exchange}>
          <Message sender="나" text={item.sent} mine />
          {!!item.reply && <Message sender={friendName} text={item.reply} />}
          {!item.reply && item.id === pending?.id && <ReplyPending name={friendName} />}
          <SourceLinks exchange={item} />
        </View>
      )} />
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.68 },
  list: { flexGrow: 0, flexShrink: 1 },
  note: { paddingVertical: 12, color: colors.green, fontSize: 18 },
  exchange: { gap: 6, paddingBottom: 18 },
  message: { maxWidth: '96%', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9, gap: 2 },
  mine: { alignSelf: 'flex-end', backgroundColor: '#e6ecd7' },
  theirs: { alignSelf: 'flex-start', backgroundColor: '#f3ecdf' },
  sender: { color: colors.green, fontSize: 17, fontWeight: '700' },
  body: { color: colors.ink, fontSize: 21, lineHeight: 31 },
  source: { minHeight: 50, justifyContent: 'center' },
  sourceLabel: { color: colors.green, fontSize: 19, textDecorationLine: 'underline' },
});
