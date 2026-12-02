import { answer, friends, startTopic, type Exchange, type FriendId, type Topic, type Turn } from './conversation';

type SessionExchange = Exchange & { useAsContext: boolean };
type ReplySource = 'device' | 'model' | 'unavailable';
type Chat = { turn: Turn; exchanges: SessionExchange[]; source: ReplySource };
type ModelRequest = { key: string; friend: FriendId; message: string; history: Exchange[] };
export type Session = {
  friend: FriendId;
  topics: Partial<Record<FriendId, Topic>>;
  chats: Record<string, Chat>;
  pending: ModelRequest | null;
};
type Action =
  | { type: 'friend'; friend: FriendId }
  | { type: 'topic'; topic: Topic }
  | { type: 'send'; message: string; modelEnabled: boolean; practice: boolean }
  | { type: 'finish'; request: ModelRequest; text?: string }
  | { type: 'useDeviceReply' };

function newChat(friend: FriendId, topic: Topic, greet = false): Chat {
  const turn = startTopic(friend, topic);
  if (greet) return { turn: { ...turn, text: friends[friend].hello, pose: 'wave' }, exchanges: [], source: 'device' };
  return { turn, exchanges: [], source: 'device' };
}

export function createSession(friend: FriendId): Session {
  return { friend, topics: { [friend]: '말동무' }, chats: { [friend + '/말동무']: newChat(friend, '말동무') }, pending: null };
}

export function activeChat(state: Session): Chat {
  return state.chats[state.friend + '/' + state.topics[state.friend]];
}

export function updateSession(state: Session, action: Action): Session {
  if (action.type === 'friend' || action.type === 'topic') {
    const friend = action.type === 'friend' ? action.friend : state.friend;
    const topic = action.type === 'topic' ? action.topic : state.topics[friend] ?? '말동무';
    const key = friend + '/' + topic;
    return {
      friend, pending: null, topics: { ...state.topics, [friend]: topic },
      chats: state.chats[key] ? state.chats : { ...state.chats, [key]: newChat(friend, topic, action.type === 'friend') },
    };
  }
  if (action.type === 'useDeviceReply') return state.pending ? { ...state, pending: null } : state;
  if (action.type === 'finish') {
    if (action.request !== state.pending) return state;
    const key = action.request.key;
    const chat = state.chats[key];
    const updated: Chat = { ...chat, source: 'unavailable' };
    if (action.text) {
      updated.source = 'model';
      updated.turn = { ...chat.turn, text: action.text, cue: undefined, suggestion: undefined };
      updated.exchanges = [...chat.exchanges];
      const last = updated.exchanges.length - 1;
      updated.exchanges[last] = { ...updated.exchanges[last], reply: action.text };
    }
    return { ...state, pending: null, chats: { ...state.chats, [key]: updated } };
  }

  const message = action.message.trim().normalize('NFC');
  if (!message) return state;
  const chat = activeChat(state);
  const turn = answer(state.friend, chat.turn, message, chat.exchanges);
  const key = state.friend + '/' + turn.topic;
  const previous = state.chats[key]?.exchanges ?? [];
  const useAsContext = !action.practice && turn.topic === '말동무' && !turn.localOnly;
  const exchanges = [...previous, { sent: message, reply: turn.text, useAsContext }].slice(-30);
  const pending = action.modelEnabled && useAsContext ? {
    key, friend: state.friend, message,
    history: previous.filter(item => item.useAsContext).slice(-4).map(({ sent, reply }) => ({ sent, reply })),
  } : null;
  return {
    ...state, pending, topics: { ...state.topics, [state.friend]: turn.topic },
    chats: { ...state.chats, [key]: { turn, exchanges, source: 'device' } },
  };
}
