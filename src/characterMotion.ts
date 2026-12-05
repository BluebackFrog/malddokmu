import type { FriendId } from './conversation';

// 완성된 원화의 크기와 발바닥 높이. 발 아래에는 접지 그림자를 위한 투명 여백이 있다.
export const restingArt = {
  hodam: { width: 280, height: 314, foot: 305, roomX: 253, roomY: 509, heightToWidth: 0.61 },
  boksil: { width: 243, height: 324, foot: 314, roomX: 275, roomY: 525, heightToWidth: 0.61 },
  dodam: { width: 248, height: 308, foot: 299, roomX: 270, roomY: 495, heightToWidth: 0.66 },
  boksoon: { width: 328, height: 555, foot: 539, roomX: 257, roomY: 538, heightToWidth: 0.74 },
  deoksu: { width: 234, height: 584, foot: 567, roomX: 274, roomY: 520, heightToWidth: 0.85 },
} satisfies Record<FriendId, { width: number; height: number; foot: number; roomX: number; roomY: number; heightToWidth: number }>;

export function fitRestingScene(friend: FriendId, width: number, height: number, space: { y: number; height: number }) {
  const art = restingArt[friend];
  const top = Math.max(0, space.y);
  const bottom = Math.min(height, space.y + space.height);
  const available = Math.max(0, bottom - top);
  const scale = Math.max(0, Math.min(
    (width - 12) / art.width,
    (available - 12) / art.height,
    width * art.heightToWidth / art.height,
    height * 0.52 / art.height,
  ));
  const actor = {
    width: art.width * scale, height: art.height * scale,
    left: (width - art.width * scale) / 2, top: top + (available - art.height * scale) / 2,
  };
  const foot = art.foot * scale;
  const ground = scale ? actor.top + foot : height * art.roomY / 768;
  // 말풍선에 따라 자리가 좁아져도 발밑에는 원래 방의 마루나 흙바닥이 온다.
  const roomScale = Math.max(width / (2 * art.roomX), width / (2 * (512 - art.roomX)),
    ground / art.roomY, (height - ground) / (768 - art.roomY));
  const room = {
    left: width / 2 - art.roomX * roomScale, top: ground - art.roomY * roomScale,
    width: 512 * roomScale, height: 768 * roomScale,
  };
  return { actor, foot, room };
}

export function breathingScale(phase: number, height: number) {
  'worklet';
  // 발은 고정하고, 정수리도 한 호흡 동안 최대 1.2dp만 움직인다.
  const depth = Math.min(0.004, 1.2 / Math.max(1, height));
  return 1 + depth * (1 - Math.cos(phase * 2 * Math.PI)) / 2;
}
