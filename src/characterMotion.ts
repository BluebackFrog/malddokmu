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

export function breathLift(seconds: number, period: number, lift: number, scale: number) {
  'worklet';
  const distance = Math.min(lift, 1.8 / Math.max(0.001, scale));
  return distance * (1 - Math.cos(seconds * 2 * Math.PI / period)) / 2;
}

function pulse(t: number) {
  'worklet';
  if (t <= 0 || t >= 1) return 0;
  return Math.sin(Math.PI * t) ** 2;
}

export function idleAngle(friend: FriendId, seconds: number) {
  'worklet';
  if (friend === 'boksil' || friend === 'hodam') {
    const puppy = friend === 'boksil';
    const t = (seconds % (puppy ? 5.3 : 9.6)) - (puppy ? 0.65 : 1.35);
    const duration = puppy ? 2.35 : 4.9;
    const cycles = puppy ? 3 : 1.5;
    return (puppy ? 14 : 7.5) * pulse(t / duration) * Math.sin(2 * Math.PI * cycles * t / duration);
  }
  if (friend === 'boksoon') {
    const t = seconds % 16.4;
    // 손을 들었다가 무릎에서 멈춘다. 가끔 두 번 토닥이고 충분히 쉰다.
    return 3.7 * (pulse((t - 2.1) / 0.82) + pulse((t - 10.4) / 0.88)) + 2.1 * pulse((t - 11.45) / 0.68);
  }
  if (friend === 'deoksu') return 2.25 * pulse(((seconds % 7.8) - 1.5) / 3.2);
  return 0;
}

export function mouthOpening(seconds: number) {
  'worklet';
  // 한 어절에 네 번 부드럽게 여닫고, 다음 어절까지 입을 다문다.
  const phrase = seconds % 1.68;
  if (phrase >= 1.38) return 0;
  const t = phrase / 1.38;
  const beat = 4 * t + 0.08 * Math.sin(2 * Math.PI * t);
  const strength = 0.92 + 0.08 * Math.cos(2 * Math.PI * t);
  return Math.sin(Math.PI * beat) ** 2 * strength;
}
