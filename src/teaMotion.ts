import type { Point } from './rigMesh';

export const teaTable = { kettle: [54, -128] as Point, cup: [32, -118] as Point };
export const teaTile = { kettle: 39, cup: 40, fingers: 41 } as const;

type Pose = { hand: Point; lean: number; gaze: number; closed: number; wrist: number; sip: number; reach: number };
const lap: Pose = { hand: [9, -77], lean: 0, gaze: 0, closed: 0, wrist: -0.20, sip: 0, reach: 0 };
const kettle = { ...lap, hand: teaTable.kettle, lean: .12, gaze: .23, wrist: -1.20, reach: 1 };
const cup = { ...lap, hand: teaTable.cup, lean: .10, gaze: .22, wrist: -.95, reach: 1 };
const pour = { ...kettle, hand: [44, -145] as Point, lean: .09, closed: 1 };

// 같은 손이 차를 따르고 잔을 든다. 잔이 입술에 닿은 다음에만 기울인다.
const poses: Record<number, Pose> = {
  16: lap, 17: kettle, 18: { ...kettle, closed: 1 }, 32: pour,
  34: { ...pour, hand: [33, -147], wrist: -1.57 },
  19: cup, 20: { ...cup, closed: 1 },
  21: { ...cup, hand: [19, -141], lean: .11, gaze: .24, closed: 1 },
  22: { ...cup, hand: [17, -146], lean: .12, gaze: .20, closed: 1, sip: 1 },
  23: { ...cup, hand: [17, -146], lean: .12, gaze: .14, closed: 1, sip: 1 },
};

export function teaPose(previous: number, current: number, progress: number) {
  'worklet';
  const a = poses[previous] ?? lap, b = poses[current] ?? lap;
  const t = progress * progress * (3 - 2 * progress);
  const mix = (x: number, y: number) => x + (y - x) * t;
  return {
    grip: [mix(a.hand[0], b.hand[0]), mix(a.hand[1], b.hand[1])] as Point,
    lean: mix(a.lean, b.lean), gaze: mix(a.gaze, b.gaze), closed: mix(a.closed, b.closed),
    wrist: mix(a.wrist, b.wrist), sip: mix(a.sip, b.sip),
    reach: mix(a.reach, b.reach),
    lift: mix(previous === 21 ? 0.6 : a.sip, current === 21 ? 0.6 : b.sip),
    tip: mix(Number(previous === 23), Number(current === 23)),
  };
}
