import type { FriendId } from './conversation';

// 방 그림에서 발이 닿는 높이와 캐릭터별 바닥 그림자의 폭.
type Stage = { floorY: number; frontHeight: number; shadowWidth: number };
export const stages: Record<FriendId, Stage> = {
  boksil: { frontHeight: 127, floorY: 525, shadowWidth: 190 },
  hodam: { frontHeight: 130, floorY: 509, shadowWidth: 158 },
  dodam: { frontHeight: 213.5, floorY: 495, shadowWidth: 250 },
  boksoon: { frontHeight: 254, floorY: 538, shadowWidth: 143 },
  deoksu: { frontHeight: 275, floorY: 520, shadowWidth: 161 },
};
