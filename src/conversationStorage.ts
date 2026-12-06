import AsyncStorage from '@react-native-async-storage/async-storage';

import type { ChatSource } from './chat';
import { companionProfiles, defaultFriend } from './companionProfiles';
import type { FriendId, Topic } from './conversation';
import { replyParagraph } from './replyText';
import { historicalHealthSource, healthSources, type HealthSource } from './healthEducation';

const archiveKey = 'malddokmu.conversations.v2';
export const webGuestId = 'web-guest';
const legacySessionKey = 'malddokmu.conversations.v1';
const legacyFriendKey = 'malddokmu.preferredFriend';
export const historyLimit = 30;
export const historyTopics: readonly Topic[] = ['말동무', '건강정보', '유머', '끝말잇기'];

export type StoredExchange = {
  id: string;
  sent: string;
  reply: string;
  sources?: ChatSource[];
  healthSource?: HealthSource;
};
export type ConversationArchive = { friend: FriendId; speechMuted?: boolean; speechVolume?: number; chats: Record<string, StoredExchange[]> };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFriend(value: unknown): value is FriendId {
  return typeof value === 'string' && Object.hasOwn(companionProfiles, value);
}

function isTopic(value: unknown): value is Topic {
  return historyTopics.some(topic => topic === value);
}

function validSource(value: unknown): value is ChatSource {
  return isRecord(value) && typeof value.title === 'string' && typeof value.url === 'string' && /^https:\/\//i.test(value.url);
}

function validExchange(value: unknown): value is StoredExchange {
  return isRecord(value) && typeof value.id === 'string' && value.id.length > 0 &&
    typeof value.sent === 'string' && typeof value.reply === 'string' &&
    (value.sources === undefined || (Array.isArray(value.sources) && value.sources.every(validSource))) &&
    (value.healthSource === undefined || (typeof value.healthSource === 'string' && Object.hasOwn(healthSources, value.healthSource)));
}

function invalidArchive(): never {
  throw new Error('저장된 대화 기록을 읽을 수 없어요.');
}

function decodeArchive(raw: string, legacy: boolean): ConversationArchive {
  const data: unknown = JSON.parse(raw);
  if (!isRecord(data) || !isFriend(data.friend) || !isRecord(data.chats)) return invalidArchive();
  if (legacy) {
    if (!isRecord(data.topics) || !isTopic(data.topics[data.friend])) return invalidArchive();
    for (const [friend, topic] of Object.entries(data.topics)) {
      if (!isFriend(friend) || !isTopic(topic) || !Object.hasOwn(data.chats, `${friend}/${topic}`)) return invalidArchive();
    }
  }
  const chats: ConversationArchive['chats'] = {};
  for (const [key, chat] of Object.entries(data.chats)) {
    const [friend, topic] = key.split('/');
    if (!isFriend(friend) || !isTopic(topic) || key !== `${friend}/${topic}`) return invalidArchive();
    if (!legacy) {
      if (!Array.isArray(chat) || !chat.every(validExchange)) return invalidArchive();
      chats[key] = chat.slice(-historyLimit).map(item => ({ ...item, reply: replyParagraph(item.reply) }));
      continue;
    }
    // 이전 판의 진행 상태와 연습 예시는 복원하지 않고, 실제로 주고받은 문답만 가져온다.
    if (!isRecord(chat) || !Array.isArray(chat.exchanges)) return invalidArchive();
    chats[key] = chat.exchanges.map((item: unknown, index: number) => {
      if (!isRecord(item)) return invalidArchive();
      const exchange = { ...item, id: `v1/${key}/${index}` };
      if (!validExchange(exchange)) return invalidArchive();
      const { id, sent, sources } = exchange;
      const reply = replyParagraph(exchange.reply);
      const healthSource = topic === '건강정보' ? historicalHealthSource(reply, exchange.healthSource) : undefined;
      return { id, sent, reply, sources, healthSource };
    }).slice(-historyLimit);
  }
  const archive: ConversationArchive = { friend: data.friend, chats };
  if (data.speechMuted === true) archive.speechMuted = true;
  if (typeof data.speechVolume === 'number' && data.speechVolume >= 0 && data.speechVolume <= 1) archive.speechVolume = data.speechVolume;
  return archive;
}

async function readArchive(userId?: string): Promise<ConversationArchive> {
  const current = await AsyncStorage.getItem(userId ? `${archiveKey}.${userId}` : archiveKey);
  if (current !== null) return decodeArchive(current, false);
  if (userId) return { friend: defaultFriend, chats: {} };
  const previous = await AsyncStorage.getItem(legacySessionKey);
  if (previous !== null) return decodeArchive(previous, true);
  const friend = await AsyncStorage.getItem(legacyFriendKey);
  return { friend: isFriend(friend) ? friend : defaultFriend, chats: {} };
}

let writeQueue = Promise.resolve();

export function loadConversation(userId?: string): Promise<ConversationArchive> {
  return writeQueue.then(() => readArchive(userId));
}

function updateArchive(update: (archive: ConversationArchive) => ConversationArchive, userId?: string): Promise<ConversationArchive> {
  // 기록을 읽은 뒤 쓰는 과정 전체를 순서대로 실행한다. 읽기가 실패하면 기존 저장값을 보존한다.
  const write = writeQueue.then(async () => {
    const archive = update(await readArchive(userId));
    await AsyncStorage.setItem(userId ? `${archiveKey}.${userId}` : archiveKey, JSON.stringify(archive));
    return archive;
  });
  writeQueue = write.then(() => {}, () => {});
  return write;
}

export function saveSpeechMuted(speechMuted: boolean, userId?: string): Promise<ConversationArchive> {
  return updateArchive(archive => ({ ...archive, speechMuted }), userId);
}

export function saveVoiceSettings(autoRead: boolean, volume: number, userId?: string): Promise<ConversationArchive> {
  if (!Number.isFinite(volume) || volume < 0 || volume > 1) return Promise.reject(new RangeError('음량은 0~1 사이여야 해요.'));
  return updateArchive(archive => ({ ...archive, speechMuted: !autoRead, speechVolume: volume }), userId);
}

export function savePreferredFriend(friend: FriendId, userId?: string): Promise<ConversationArchive> {
  return updateArchive(archive => ({ ...archive, friend }), userId);
}

export function withExchange(archive: ConversationArchive, friend: FriendId, topic: Topic, exchange: StoredExchange, previousTopic?: Topic): ConversationArchive {
  if (!validExchange(exchange)) throw new Error('이 문답을 저장할 수 없어요.');
  const key = `${friend}/${topic}`;
  const exchanges = [...(archive.chats[key] ?? [])];
  const index = exchanges.findIndex(item => item.id === exchange.id);
  if (index < 0) exchanges.push(exchange);
  else exchanges[index] = exchange;
  const chats = { ...archive.chats, [key]: exchanges.slice(-historyLimit) };
  // 음성 명령으로 주제가 바뀌면 받아쓴 말과 답변을 같은 주제에 한 번만 남긴다.
  if (previousTopic && previousTopic !== topic) {
    const previousKey = `${friend}/${previousTopic}`;
    if (chats[previousKey]) chats[previousKey] = chats[previousKey].filter(item => item.id !== exchange.id);
  }
  return { ...archive, chats };
}

export function saveExchange(friend: FriendId, topic: Topic, exchange: StoredExchange, userId?: string, previousTopic?: Topic): Promise<ConversationArchive> {
  return updateArchive(archive => withExchange(archive, friend, topic, exchange, previousTopic), userId);
}

export async function clearConversation(userId: string): Promise<void> {
  await writeQueue;
  await AsyncStorage.removeItem(`${archiveKey}.${userId}`);
}
