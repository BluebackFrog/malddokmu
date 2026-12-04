import type { FriendId } from './conversation';
import { stageWidth } from './idleActivities';

// 산책 경사와 인사·도약을 포함해 출발점 바닥 위아래로 원화가 차지하는 범위.
type Stage = { floorY: number; aboveFloor: number; belowFloor: number; shadowWidth: number };
export const stages: Record<FriendId, Stage> = {
  boksil: { aboveFloor: 172, belowFloor: 20, floorY: 525, shadowWidth: 190 },
  hodam: { aboveFloor: 174, belowFloor: 22, floorY: 509, shadowWidth: 158 },
  dodam: { aboveFloor: 240, belowFloor: 13, floorY: 495, shadowWidth: 250 },
  boksoon: { aboveFloor: 278, belowFloor: 6, floorY: 538, shadowWidth: 143 },
  deoksu: { aboveFloor: 307, belowFloor: 12, floorY: 520, shadowWidth: 161 },
};

export function fitCharacter(friend: FriendId, width: number, height: number, space: { y: number; height: number }) {
  const { aboveFloor, belowFloor } = stages[friend];
  const animal = friend === 'boksil' || friend === 'hodam';
  const scale = Math.min(
    1.5 * Math.min(height / 710, width / stageWidth) * (animal ? 1.12 : 1),
    Math.max(0, space.height - 12) / (aboveFloor + belowFloor),
  );
  return { scale, groundY: space.y + (space.height + (aboveFloor - belowFloor) * scale) / 2 };
}

// 출발할 때 캐릭터가 먼저 움직이고, 멈추면 카메라가 같은 자리까지 부드럽게 따라온다.
export function followCharacter(center: number, actor: number, frameMs: number, maxLag: number) {
  'worklet';
  const lag = Math.max(-maxLag, Math.min(maxLag, (actor - center) * Math.exp(-frameMs / 260)));
  return Math.abs(lag) < 0.02 ? actor : actor - lag;
}
