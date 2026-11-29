import type { FriendId } from './conversation';

// 방 그림에서 발이 닿는 높이와 캐릭터별 바닥 그림자의 폭.
type Stage = { floorY: number; shadowWidth: number };
export const stages: Record<FriendId, Stage> = {
  boksil: { floorY: 525, shadowWidth: 190 },
  hodam: { floorY: 509, shadowWidth: 158 },
  dodam: { floorY: 495, shadowWidth: 250 },
  boksoon: { floorY: 538, shadowWidth: 143 },
  deoksu: { floorY: 520, shadowWidth: 161 },
};
