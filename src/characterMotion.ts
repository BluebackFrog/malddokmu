import type { FriendId, Pose } from './conversation';

export const crop = { x: 80, y: 144, width: 368, height: 416 };
const poseRow: Record<Pose, number> = { listen: 0, wave: 1, apple: 2, relax: 3 };
// Centers of the same forepaw in the original seated, waving and apple drawings.
const boksilPaw: Record<Pose, Point> = {
  listen: [246, 367], relax: [246, 367], wave: [289, 179], apple: [297, 198],
};
const boksilWag: Record<Pose, { beats: number; strength: number }> = {
  listen: { beats: 7, strength: 0.72 },
  wave: { beats: 11, strength: 1 },
  apple: { beats: 6, strength: 0.58 },
  relax: { beats: 4, strength: 0.35 },
};
type Point = [number, number];
// 인사·사과 자세에서 어깨 앞부분은 고정하고 팔꿈치를 축으로 손을 움직인다.
type ArmJoints = [shoulderX: number, shoulderY: number, elbowX: number, elbowY: number];
type Rig = {
  cycleMs: number; feet: Point; shadowWidth: number;
  // The planted feet in each source row relative to the listening row, in atlas pixels.
  footOffsets: [Point, Point, Point, Point];
  headCenters: Record<Pose, Point>; headSize: Point;
  tilt: number; nod: number; sway: number; breath: number;
  arms: { wave: ArmJoints; apple: ArmJoints };
  tail?: { root: Point; angle: number; beats: number };
};

export const rigs: Record<FriendId, Rig> = {
  hodam: {
    cycleMs: 14300, feet: [253, 509], shadowWidth: 158,
    footOffsets: [[0, 0], [-13, 0], [0, 0], [-1, 0]],
    headCenters: { listen: [191, 151], wave: [168, 150], apple: [192, 150], relax: [185, 151] },
    headSize: [80, 66], tilt: 0.038, nod: 1.6, sway: 2.5, breath: 3.8,
    arms: { wave: [216, 222, 238, 247], apple: [231, 226, 256, 248] },
    tail: { root: [89, 313], angle: 0.095, beats: 5 },
  },
  boksil: {
    cycleMs: 11200, feet: [275, 525], shadowWidth: 190,
    footOffsets: [[0, 0], [-1, 0], [0, 0], [0, 0]],
    headCenters: { listen: [191, 140], wave: [185, 141], apple: [192, 134], relax: [194, 139] },
    headSize: [78, 77], tilt: -0.055, nod: 2.4, sway: 3, breath: 2.6,
    arms: { wave: [257, 229, 274, 236], apple: [260, 230, 281, 238] },
    tail: { root: [112, 321], angle: 0.145, beats: 11 },
  },
  dodam: {
    cycleMs: 13500, feet: [270, 495], shadowWidth: 250,
    footOffsets: [[0, 0], [-12, 0], [-2, 2], [-15, 2]],
    headCenters: { listen: [172, 138], wave: [155, 133], apple: [161, 136], relax: [164, 135] },
    headSize: [84, 71], tilt: -0.032, nod: 3.7, sway: 1.8, breath: 2.5,
    arms: { wave: [249, 178, 269, 235], apple: [256, 178, 279, 244] },
  },
  boksoon: {
    cycleMs: 14800, feet: [257, 538], shadowWidth: 143,
    footOffsets: [[0, 0], [-9, 0], [0, 0], [-9, 0]],
    headCenters: { listen: [179, 104], wave: [172, 103], apple: [179, 104], relax: [172, 104] },
    headSize: [64, 54], tilt: 0.038, nod: 2.8, sway: 3.6, breath: 3.3,
    arms: { wave: [139, 155, 117, 196], apple: [241, 157, 258, 198] },
  },
  deoksu: {
    cycleMs: 16800, feet: [274, 520], shadowWidth: 161,
    footOffsets: [[0, 0], [-1, 0], [0, 0], [-2, 0]],
    headCenters: { listen: [201, 100], wave: [195, 101], apple: [201, 99], relax: [201, 99] },
    headSize: [66, 59], tilt: -0.05, nod: 2.9, sway: -3.2, breath: 2.3,
    arms: { wave: [234, 155, 257, 201], apple: [239, 155, 260, 200] },
  },
};

// At 24 Hz the dog's paw travels from the floor to shoulder height in half a second.
export function poseFrames(friend: FriendId) {
  'worklet';
  return friend === 'boksil' ? 12 : 6;
}
export type PoseChange = { from: Pose; to: Pose; start: number };

export function advancePose(change: PoseChange, wanted: Pose, tick: number, duration: number): PoseChange {
  'worklet';
  if (change.from !== change.to && tick - change.start < duration) {
    if (wanted !== change.from) return change;
    // Reversing at the complementary phase preserves the exact blend of the two drawings.
    return { from: change.to, to: change.from, start: 2 * tick - duration - change.start };
  }
  if (wanted !== change.to) return { from: change.to, to: wanted, start: tick };
  return change.from === change.to ? change : { from: wanted, to: wanted, start: tick };
}

function pulse(ms: number, start: number, duration: number) {
  'worklet';
  const progress = (ms - start) / duration;
  if (progress <= 0 || progress >= 1) return 0;
  const value = Math.sin(Math.PI * progress);
  return value * value;
}

function smoothRange(value: number, start: number, end: number) {
  'worklet';
  const t = Math.max(0, Math.min(1, (value - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

function poseParts(rig: Rig, friend: FriendId, pose: Pose, breath: number, t: number, wave: number) {
  'worklet';
  const joints = pose === 'apple' ? rig.arms.apple : rig.arms.wave;
  const face = rig.headCenters[pose];
  const outward = Math.sign(joints[2] - face[0]);
  const shift = rig.footOffsets[poseRow[pose]];
  const angle = pose === 'wave' ? outward * wave : pose === 'apple' ? 0.026 * breath : 0;
  const support = pose === 'apple' || (friend === 'dodam' && pose === 'listen');
  return {
    face: [face[0] - shift[0], face[1] - shift[1]], shift,
    joints: [joints[0] - shift[0], joints[1] - shift[1], joints[2] - shift[0], joints[3] - shift[1]],
    parts: [poseRow[pose], Number(support), angle, pose === 'apple' ? 0.012 * Math.sin(2 * t) : 0],
  };
}

export function characterUniforms(friend: FriendId, change: PoseChange, tick: number, focus: number, reactionTick: number | null) {
  'worklet';
  const rig = rigs[friend];
  const elapsedMs = tick * 1000 / 24;
  const loopMs = elapsedMs % rig.cycleMs;
  const t = 2 * Math.PI * loopMs / rig.cycleMs;
  const age = reactionTick === null ? -1 : (tick - reactionTick) * 1000 / 24;
  const progress = Math.min(1, Math.max(0, (tick - change.start) / poseFrames(friend)));
  const blend = change.from === change.to ? 1 : progress * progress * (3 - 2 * progress);
  const breath = Math.sin(3 * t);
  const glance = pulse(loopMs, rig.cycleMs * 0.12, rig.cycleMs * 0.24)
    - 0.65 * pulse(loopMs, rig.cycleMs * 0.58, rig.cycleMs * 0.29);
  const nod = pulse(age, 100, 440) - 0.25 * pulse(age, 540, 310);
  const wave = 0.23 * pulse(age, 85, 460) + 0.15 * pulse(age, 550, 420);
  const current = poseParts(rig, friend, change.to, breath, t, wave);
  const previous = blend < 1 ? poseParts(rig, friend, change.from, breath, t, wave) : current;
  const dog = friend === 'boksil';
  const pawFrom = boksilPaw[change.from], pawTo = boksilPaw[change.to];
  const pawTravel = Math.hypot(pawTo[0] - pawFrom[0], pawTo[1] - pawFrom[1]);
  const waving = (change.from === 'wave' ? 1 - blend : 0) + (change.to === 'wave' ? blend : 0);
  const holding = (change.from === 'apple' ? 1 - blend : 0) + (change.to === 'apple' ? blend : 0);
  // Show the pad as soon as it lifts. Introduce the apple only once the palm faces up.
  const pawWeights = [1 - smoothRange(waving + holding, 0.03, 0.24), smoothRange(holding, 0.74, 1)];
  // Pass outside the chest, keeping the wrist away from the shoulder even halfway up.
  const pawX = pawFrom[0] + (pawTo[0] - pawFrom[0]) * blend
    + 0.95 * pawTravel * blend * (1 - blend) + 49 * wave * waving;
  const pawY = pawFrom[1] + (pawTo[1] - pawFrom[1]) * blend + 19 * wave * waving;
  const tail = rig.tail;
  let tailAngle = 0;
  let tipAngle = 0;
  if (tail) {
    if (friend === 'boksil') {
      const burst = 0.5 + 0.5 * Math.cos(2 * t);
      const before = boksilWag[change.from], after = boksilWag[change.to];
      const a = (before.strength + 0.2 * focus) * (1 - blend);
      const b = (after.strength + 0.2 * focus) * blend;
      const amplitude = tail.angle * (0.15 + 0.85 * burst * burst);
      const greeting = pulse(age, 160, 1250);
      tailAngle = amplitude * (a * Math.sin(before.beats * t) + b * Math.sin(after.beats * t))
        + 0.12 * greeting * Math.sin(age * 0.012);
      tipAngle = amplitude * (a * Math.sin(before.beats * t - 0.55) + b * Math.sin(after.beats * t - 0.55))
        + 0.15 * greeting * Math.sin(age * 0.012 - 0.55);
    } else {
      const amplitude = tail.angle * (0.75 + 0.25 * Math.cos(t) + 0.3 * focus);
      tailAngle = amplitude * Math.sin(tail.beats * t);
      tipAngle = amplitude * Math.sin(tail.beats * t - 0.42);
    }
  }
  return {
    tileSize: [crop.width, crop.height], blend, dog: Number(dog),
    pawWeights, pawAt: [pawX, pawY],
    foot: [rig.feet[0] - crop.x, rig.feet[1] - crop.y],
    face: current.face, oldFace: previous.face, faceSize: rig.headSize,
    atlasShift: current.shift, oldAtlasShift: previous.shift,
    partsNow: current.parts, partsBefore: previous.parts, joints: current.joints, oldJoints: previous.joints,
    lean: rig.sway * glance, rise: rig.breath * (0.73 * breath + 0.06 * Math.sin(6 * t)),
    tilt: rig.tilt * (0.75 * glance + 0.75 * focus + 0.24 * nod),
    nod: rig.nod * (0.35 * glance + 2.35 * nod) + 1.2 * focus,
    yaw: 0.077 * glance + 0.03 * focus,
    earAngle: friend === 'boksil' ? 0.14 * pulse(age, 240, 290) - 0.055 * pulse(age, 535, 250)
      + 0.1 * pulse(loopMs, 7260, 290) - 0.045 * pulse(loopMs, 7540, 240) : 0,
    hasTail: Number(Boolean(tail)), tailRoot: tail?.root ?? [0, 0],
    tailAngle, tipAngle,
  };
}
