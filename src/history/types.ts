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

// 구버전 API는 첫 기록만 처리하므로, 응답에서 확인한 항목만 기기에서 지운다.
export const historyBatchLimit = 8;
export type HistoryOutcome = 'saved' | 'retained' | 'pending';
