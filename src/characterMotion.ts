import type { FriendId, Pose } from './conversation';

export const crop = { x: 80, y: 144, width: 368, height: 416 };
export const poseRows = { listen: 0, wave: 1, apple: 2, relax: 3, attentive: 4 } as const;
type PoseRow = (typeof poseRows)[keyof typeof poseRows];
type Point = [number, number];
// 원화 왼쪽 위를 기준으로 아래팔이 시작하는 지점과 손목을 표시한다. 꼬리는 밑동과 중간 지점을 쓴다.
type Joint = [number, number, number, number];
type Stage = {
  feet: Point; shadowWidth: number; chest: Point; wave: Joint; waveSeconds: number;
  apple?: Joint; tail?: Joint;
};

export const stages: Record<FriendId, Stage> = {
  boksil: {
    feet: [275, 525], shadowWidth: 190, chest: [210, 272],
    wave: [280, 242, 287, 220], waveSeconds: 0.84, tail: [104, 308, 93, 253],
  },
  hodam: {
    feet: [253, 509], shadowWidth: 158, chest: [176, 246],
    wave: [252, 236, 265, 212], waveSeconds: 1.36, tail: [65, 312, 65, 247],
  },
  dodam: {
    feet: [270, 495], shadowWidth: 250, chest: [190, 233],
    wave: [261, 216, 262, 200], waveSeconds: 1.02, apple: [254, 254, 257, 230],
  },
  boksoon: {
    feet: [257, 538], shadowWidth: 143, chest: [177, 180],
    wave: [134, 172, 131, 156], waveSeconds: 1.17, apple: [132, 171, 125, 153],
  },
  deoksu: {
    feet: [274, 520], shadowWidth: 161, chest: [185, 178],
    wave: [252, 152, 254, 142], waveSeconds: 1.43, apple: [218, 170, 226, 160],
  },
};

export function artworkRow(pose: Pose, attentive: boolean): PoseRow {
  return pose === 'listen' && attentive ? poseRows.attentive : poseRows[pose];
}

const stillJoint: Joint = [0, 0, 0, -1];
const turn = 2 * Math.PI;

export function poseMotion(friend: FriendId, row: PoseRow, seconds: number) {
  'worklet';
  const stage = stages[friend];
  let joint = stillJoint;
  let bend = 0;
  let twist = 0;
  let breath = 0;
  let blink = 0;
  if (row === poseRows.wave) {
    joint = stage.wave;
    const phase = turn * seconds / stage.waveSeconds;
    const strength = 0.66 + 0.34 * Math.cos(phase / 3);
    if (friend === 'hodam') {
      // 앞발이 볼에 닿아 있는 호담이는 바깥쪽으로만 손을 흔든다.
      const outward = (1 - Math.cos(phase)) / 2;
      bend = 0.26 * strength * outward;
      twist = 0.15 * strength * outward * outward;
    } else {
      bend = 0.17 * strength * Math.sin(phase);
      // 손목은 팔보다 조금 늦게 따라온다. 시작 자세에서는 두 각도가 모두 0이다.
      twist = 0.16 * strength * (Math.sin(phase - 0.35) + Math.sin(0.35));
    }
  } else {
    const rhythm = turn * seconds / (3 + stage.waveSeconds);
    breath = (row === poseRows.relax ? 1.7 : 1.1) * Math.sin(rhythm);
    if (stage.tail) {
      joint = stage.tail;
      const wag = turn * seconds / (stage.waveSeconds * 1.5);
      bend = (row === poseRows.relax ? 0.036 : 0.088) * Math.sin(wag);
    } else if (row === poseRows.apple && stage.apple) {
      joint = stage.apple;
      bend = 0.052 * Math.sin(rhythm);
      twist = -0.35 * bend;
    }
    if (row === poseRows.listen || row === poseRows.attentive) {
      const t = (seconds % (3.3 + stage.waveSeconds) - 1.65) / 0.22;
      if (t > 0 && t < 1) blink = Math.sin(Math.PI * t) ** 2;
    }
  }
  return { joint, motion: [bend, twist, breath, blink] };
}
