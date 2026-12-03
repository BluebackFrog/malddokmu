import * as Linking from 'expo-linking';
import { useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { companionProfiles } from './companionProfiles';
import type { FriendId, Topic } from './conversation';
import { historyLimit, historyTopics, type ConversationArchive, type StoredExchange } from './conversationStorage';
import { healthSources } from './healthEducation';
import { colors } from './styles';

type HistoryProps = {
  archive: ConversationArchive;
  friend: FriendId;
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

function SourceLinks({ exchange }: { exchange: StoredExchange }) {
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

export function ConversationHistory({ archive, friend, pending }: HistoryProps) {
  const [selectedTopic, setSelectedTopic] = useState<Topic | undefined>(pending?.topic);
  const friendName = companionProfiles[friend].name;
  const topics = historyTopics.filter(topic => topic === pending?.topic || archive.chats[`${friend}/${topic}`]?.length);
  const topic = selectedTopic && topics.includes(selectedTopic) ? selectedTopic : pending?.topic ?? topics[0];
  if (!topic) return <Text style={styles.note}>{friendName}와 나눈 대화가 여기에 쌓여요.</Text>;
  const exchanges = archive.chats[`${friend}/${topic}`] ?? [];
  const waiting = pending?.topic === topic && !exchanges.some(item => item.id === pending.id);
  return (
    <>
      <View style={styles.topicRow}>
        {topics.map(option => (
          <Pressable key={option} accessibilityRole="button" accessibilityState={{ selected: topic === option }}
            onPress={() => setSelectedTopic(option)}
            style={({ pressed }) => [styles.topic, topic === option && styles.selected, pressed && styles.pressed]}>
            <Text style={styles.topicLabel}>{option}</Text>
          </Pressable>
        ))}
      </View>
      <FlatList key={`${friend}/${topic}`} style={styles.list} data={[...exchanges].reverse()} keyExtractor={item => item.id}
        ListHeaderComponent={waiting ? (
          <View style={styles.exchange}>
            <Message sender="나" text={pending.sent} mine />
            <Message sender={friendName} text="답변을 생각하고 있어요…" />
          </View>
        ) : undefined}
        ListFooterComponent={exchanges.length >= historyLimit ? <Text style={styles.note}>이 주제의 대화는 최근 {historyLimit}번까지 남아요.</Text> : undefined}
        renderItem={({ item }) => (
          <View style={styles.exchange}>
            <Message sender="나" text={item.sent} mine />
            <Message sender={friendName} text={item.reply} />
            <SourceLinks exchange={item} />
          </View>
        )} />
    </>
  );
}

const styles = StyleSheet.create({
  topicRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 },
  topic: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, borderRadius: 12, borderColor: colors.line, borderWidth: 1 },
  selected: { backgroundColor: '#e6ecd7', borderColor: '#899b74' },
  topicLabel: { color: colors.green, fontSize: 16, fontWeight: '600' },
  pressed: { opacity: 0.68 },
  list: { flexGrow: 0, flexShrink: 1 },
  note: { paddingVertical: 12, color: colors.green, fontSize: 16 },
  exchange: { gap: 6, paddingBottom: 18 },
  message: { maxWidth: '96%', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9, gap: 2 },
  mine: { alignSelf: 'flex-end', backgroundColor: '#e6ecd7' },
  theirs: { alignSelf: 'flex-start', backgroundColor: '#f3ecdf' },
  sender: { color: colors.green, fontSize: 15, fontWeight: '700' },
  body: { color: colors.ink, fontSize: 18, lineHeight: 27 },
  source: { minHeight: 44, justifyContent: 'center' },
  sourceLabel: { color: colors.green, fontSize: 17, textDecorationLine: 'underline' },
});
