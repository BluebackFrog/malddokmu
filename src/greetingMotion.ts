import type { FriendId } from './conversation';
import { smooth } from './footsteps';
import { atlasEyeUniforms, type Eye } from './profileArtwork';
import type { Region } from './rigArtwork';
import { paintSprites, type Point, type Sprite } from './rigMesh';

const artwork: Region[] = [
  [3, 3, 196, 508, 90, 508], // boksoonBody
  [205, 3, 63, 144, 33, 10], // boksoonSleeve
  [274, 3, 45, 63, 20, 5], // boksoonRest
  [325, 3, 41, 46, 29, 41], // boksoonPalm
  [372, 3, 175, 550, 75, 550], // deoksuBody
  [553, 3, 65, 181, 39, 18], // deoksuSleeve
  [624, 3, 39, 56, 18, 3], // deoksuRest
  [669, 3, 47, 46, 26, 41], // deoksuPalm
  [722, 3, 175, 427, 87, 427], // dodamBody
  [903, 3, 60, 122, 40, 14], // dodamSleeve
  [969, 3, 44, 39, 21, 3], // dodamRest
  [1019, 3, 41, 43, 22, 38], // dodamPalm
  [1066, 3, 39, 48, 19, 0], // puppyHindL
  [1111, 3, 36, 42, 19, 0], // puppyHindR
  [1153, 3, 105, 61, 48, 17], // puppyChest
  [1264, 3, 55, 107, 28, 14], // puppyForeL
  [1325, 3, 53, 104, 29, 11], // puppyForeR
  [3, 559, 221, 184, 126, 160], // puppyHeadScarf
  [230, 559, 71, 173, 45, 145], // tigerTail
  [307, 559, 221, 47, 110, 45], // tigerHaunches
  [534, 559, 143, 109, 72, 98], // tigerBelly
  [683, 559, 96, 106, 35, 26], // tigerForeleg
  [785, 559, 67, 35, 33, 0], // tigerPaw
  [858, 559, 57, 72, 28, 65], // tigerPad
  [921, 559, 200, 144, 100, 134], // tigerHead
  [1127, 559, 203, 36, 101, 36], // tigerHindFeet
  [1336, 559, 121, 60, 61, -3], // puppyBelly
  [1463, 559, 35, 15, 16, 0], // puppyRearPawL
  [3, 749, 31, 13, 17, 0], // puppyRearPawR
];

const puppy = { hindLeft: 12, hindRight: 13, chest: 14, frontLeft: 15, frontRight: 16, head: 17, belly: 26, rearPawLeft: 27, rearPawRight: 28 };
const tiger = { tail: 18, hindLegs: 19, belly: 20, foreleg: 21, paw: 22, pad: 23, head: 24, hindFeet: 25 };
const arms = {
  boksoon: { body: 0, shoulder: [-36, -169.5], upper: 34, lower: 30.5, cuffX: -5.5, palmTurn: 0, edgeWidth: 0.22 },
  deoksu: { body: 4, shoulder: [-30, -191], upper: 40, lower: 39.5, cuffX: -8.5, palmTurn: 0.21, edgeWidth: 0.42 },
  dodam: { body: 8, shoulder: [-23, -126.5], upper: 28, lower: 24.5, cuffX: -10, palmTurn: 0.11, edgeWidth: 0.66 },
};
export const greetingSeconds = 2.65;

// 정면 원화에서 잰 눈의 중심과 피부색 위치. 안경테와 눈썹은 마스크 바깥에 둔다.
const frontEyes: Record<FriendId, [Eye, Eye]> = {
  boksoon: [
    { center: [75.5, 88.5], rx: 12.3, ry: 6.5, tilt: -0.04, skin: [76, 78] },
    { center: [118, 88.5], rx: 12.3, ry: 6.5, tilt: 0.05, skin: [118, 78] },
  ],
  deoksu: [
    { center: [58.5, 86.5], rx: 11.7, ry: 6.8, tilt: -0.14, skin: [60, 79] },
    { center: [100.5, 86], rx: 11.5, ry: 6.8, tilt: 0.08, skin: [99, 78] },
  ],
  dodam: [
    { center: [64.5, 108.5], rx: 15.3, ry: 11.1, tilt: 0.12, skin: [66, 95] },
    { center: [115.5, 108], rx: 15.2, ry: 11.3, tilt: -0.12, skin: [115, 95] },
  ],
  boksil: [
    { center: [111, 87.5], rx: 14.9, ry: 14.8, tilt: -0.14, skin: [112, 70] },
    { center: [161, 85.5], rx: 14.4, ry: 14.7, tilt: 0.14, skin: [160, 68] },
  ],
  hodam: [
    { center: [72, 74], rx: 16.1, ry: 16.6, tilt: -0.05, skin: [72, 55] },
    { center: [128, 74], rx: 16.1, ry: 16.6, tilt: 0.05, skin: [129, 55] },
  ],
};

export function greetingEyeUniforms(friend: FriendId) {
  const tile = friend === 'boksil' ? puppy.head : friend === 'hodam' ? tiger.head : arms[friend].body;
  return atlasEyeUniforms(artwork[tile], frontEyes[friend]);
}

function fromJoint(x: number, y: number, dx: number, dy: number, angle: number): Point {
  'worklet';
  return [x + dx * Math.cos(angle) - dy * Math.sin(angle), y + dx * Math.sin(angle) + dy * Math.cos(angle)];
}

function riseAndSettle(t: number, start: number, peak: number, release: number, end: number) {
  'worklet';
  return smooth((t - start) / (peak - start)) * (1 - smooth((t - release) / (end - release)));
}

function puppyJump(t: number) {
  'worklet';
  const front = riseAndSettle(t, 0.15, 0.48, 0.51, 0.85);
  const hind = riseAndSettle(t, 0.32, 0.57, 0.62, 1.04);
  return { front, hind, frontPaw: -34 * front, hindPaw: -28 * hind };
}

export function puppyGreetingClearance(t: number) {
  'worklet';
  const { frontPaw, hindPaw } = puppyJump(t);
  return -Math.max(frontPaw, hindPaw);
}

function puppyGreeting(t: number): Sprite[] {
  'worklet';
  const { front, hind, frontPaw, hindPaw } = puppyJump(t);
  const crouch = 4 * (riseAndSettle(t, 0, 0.10, 0.11, 0.26) + riseAndSettle(t, 0.83, 0.96, 1.01, 1.19));
  const chest = crouch - 21 * front - 7 * hind;
  const hips = hindPaw * 0.88 - 2 * front + 0.55 * crouch;
  // 발끝 높이를 먼저 정한다. 앞발이 뜬 뒤 뒷발이 밀고, 앞발을 짚은 뒤 뒷발이 내려온다.
  function leg(tile: number, x: number, y: number, length: number, root: number, paw: number): Sprite {
    'worklet';
    return { tile, x, y: y + root, angle: 0, heightScale: 1 + (paw - root) / length };
  }
  return [
    // 뒷발은 가슴 뒤에 접힌다. 발등까지만 길이를 조절하고 발가락 모양은 그대로 둔다.
    leg(puppy.hindLeft, -16, -33.5, 23, hips, hindPaw),
    leg(puppy.hindRight, 20, -31, 20, hips, hindPaw),
    { tile: puppy.rearPawLeft, x: -16, y: -10.5 + hindPaw, angle: 0 },
    { tile: puppy.rearPawRight, x: 20, y: -11 + hindPaw, angle: 0 },
    { tile: puppy.belly, x: 4, y: -45 + chest, angle: 0, widthScale: 0.81, heightScale: 0.94 + (hips - chest) / 36 },
    { tile: puppy.chest, x: 2, y: -47 + chest, angle: 0 },
    leg(puppy.frontLeft, -10.5, -46.5, 46.5, chest, frontPaw), leg(puppy.frontRight, 22, -46.5, 46.5, chest, frontPaw),
    { tile: puppy.head, x: 2, y: -47 + chest, angle: 0 },
  ];
}

function tigerGreeting(t: number): Sprite[] {
  'worklet';
  const rise = riseAndSettle(t, 0.10, 0.79, 1.78, 2.51);
  const pawUp = riseAndSettle(t, 0.32, 0.94, 1.59, 2.27);
  const wave = riseAndSettle(t, 0.84, 1.01, 1.55, 1.79) * Math.sin((t - 0.92) * 13);
  const chest = -32 * rise;
  // 뒷발 바닥은 고정한다. 양 어깨가 가슴과 함께 올라간 뒤 안쪽 발목만 좌우로 흔든다.
  const farAngle = 3.02 * pawUp;
  const nearAngle = -farAngle;
  const length = 1 + 0.12 * pawUp;
  const shoulderX = 28 + 4 * pawUp;
  const farWrist = fromJoint(-shoulderX, -56.5 + chest, 15, 39.5 * length, farAngle);
  const nearWrist = fromJoint(shoulderX, -56.5 + chest, -15, 39.5 * length, nearAngle);
  const palm = smooth((pawUp - 0.33) / 0.36);
  const showPad = palm >= 0.5;
  const wristAngle = farAngle - (showPad ? Math.PI : 0);
  const pawWidth = 0.45 + 0.55 * Math.abs(2 * palm - 1);
  const pawHeight = showPad ? 0.78 : 1;
  return [
    { tile: tiger.tail, x: -25, y: -25, angle: -0.37 + rise * 0.15 },
    { tile: tiger.hindLegs, x: 0, y: -17.5, angle: 0, widthScale: 0.74, heightScale: 1 + 0.49 * rise },
    { tile: tiger.hindFeet, x: 0, y: 0, angle: 0, widthScale: 0.74 },
    { tile: tiger.belly, x: 0, y: -20 - 11 * rise, angle: 0, heightScale: 1 + 0.41 * rise },
    { tile: tiger.foreleg, x: -shoulderX, y: -56.5 + chest, angle: farAngle, heightScale: length },
    { tile: showPad ? tiger.pad : tiger.paw, x: farWrist[0], y: farWrist[1], angle: wristAngle + 0.32 * wave,
      widthScale: pawWidth, heightScale: pawHeight },
    { tile: tiger.foreleg, x: shoulderX, y: -56.5 + chest, angle: nearAngle, widthScale: -1, heightScale: length },
    { tile: showPad ? tiger.pad : tiger.paw, x: nearWrist[0], y: nearWrist[1], angle: -wristAngle,
      widthScale: -pawWidth, heightScale: pawHeight },
    { tile: tiger.head, x: 0, y: -63 + chest, angle: 0.045 * rise },
  ];
}

function humanGreeting(friend: keyof typeof arms, t: number): Sprite[] {
  'worklet';
  const arm = arms[friend];
  const lift = riseAndSettle(t, 0, 0.55, 1.36, 2.06);
  const swing = Math.sin((t - 0.48) * 10) * lift;
  const upperAngle = (friend === 'dodam' ? 0.62 : 0.4) * lift;
  const palmForward = friend !== 'boksoon';
  const lowerAngle = (palmForward ? 2.91 : 2.77) * lift + 0.13 * swing;
  const elbowX = arm.cuffX * 0.57;
  const elbow = fromJoint(arm.shoulder[0], arm.shoulder[1], elbowX, arm.upper, upperAngle);
  const wrist = fromJoint(elbow[0], elbow[1], arm.cuffX - elbowX, arm.lower, lowerAngle);
  // 손이 옆날을 보일 때 손바닥과 손등을 교체한다. 내려놓은 손과 소매는 반대편 원화와 대칭이다.
  const opening = smooth((lift - 0.16) / 0.42);
  const open = opening >= 0.5;
  const wristTurn = arm.palmTurn * opening;
  const palmAngle = wristTurn + 0.10 * swing - Math.PI;
  const edge = 1 - Math.abs(2 * opening - 1);
  const turnWidth = 1 - (1 - arm.edgeWidth) * edge;
  const hand: Sprite = {
    tile: arm.body + (open ? 3 : 2), x: wrist[0], y: wrist[1],
    angle: lowerAngle + (open ? palmAngle : 0),
    scale: 1 + (palmForward ? 0.04 : 0.12) * opening,
    widthScale: turnWidth,
  };
  const sleeve: Sprite = {
    tile: arm.body + 1, x: arm.shoulder[0], y: arm.shoulder[1], angle: 0,
    frontSleeve: {
      elbowX, elbowY: arm.upper, upperAngle, lowerAngle, cuffX: arm.cuffX,
      wristTaper: friend === 'dodam' ? 1 - turnWidth * (1 - 0.36 * opening) : 0,
    },
  };
  const body: Sprite = { tile: arm.body, x: 0, y: 0, angle: 0 };
  return open && friend !== 'dodam' ? [hand, sleeve, body] : [sleeve, body, hand];
}

export function greetingMesh(friend: FriendId, seconds: number) {
  'worklet';
  if (friend === 'boksil') return paintSprites(artwork, puppyGreeting(seconds));
  if (friend === 'hodam') return paintSprites(artwork, tigerGreeting(seconds));
  return paintSprites(artwork, humanGreeting(friend, seconds));
}
