import type { FriendId, Topic } from '../conversation';

export type ConversationRecord = {
  id: string;
  conversationId: string;
  sentAt: string;
  friend: FriendId;
  topic: Topic;
  mode: '일반' | '연습';
  status: '완료' | '오류' | '취소';
  prompt: string;
  reply: string;
};
