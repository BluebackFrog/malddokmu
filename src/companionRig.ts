import type { FriendId } from './conversation';
import { dogPawStep, footstep, smooth } from './footsteps';
import type { Point, Sprite } from './rigMesh';
import { floorPlans, propCue, sampleRoute } from './idleActivities';
import { teaPose, teaTable, teaTile } from './teaMotion';

export type DialogueMotion = { wave: number; apple: number; relax: number };

type RouteState = ReturnType<typeof sampleRoute>;
type Chain = { skin: Sprite; end: Point; forearmAngle: number };
const tau = Math.PI * 2;

function mix(a: number, b: number, t: number) {
  'worklet';
  return a + (b - a) * t;
}

// 양 끝의 속도가 같은 방향일 때만 이어 주어 손이 목표를 지나쳤다 되돌아오는 것을 막는다.
function tangent(a: number, b: number) {
  'worklet';
  return a * b > 0 ? (2 * a * b) / (a + b) : 0;
}
function curve(previous: number, a: number, b: number, next: number, state: RouteState) {
  'worklet';
  const t = state.blend;
  const v0 = state.wasHolding ? 0 : tangent(a - previous, b - a);
  const v1 = tangent(b - a, next - b);
  return mix(a, b, t * t * (3 - 2 * t)) + t * (1 - t) * ((1 - t) * v0 - t * v1);
}
function piece(tile: number, at: Point, angle = 0): Sprite {
  'worklet';
  return { tile, x: at[0], y: at[1], angle };
}
function offset(at: Point, dx: number, dy: number, angle = 0): Point {
  'worklet';
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return [at[0] + c * dx - s * dy, at[1] + s * dx + c * dy];
}

// 손이나 발이 닿을 위치에서 팔꿈치와 무릎을 역산한다. 원화와 뼈의 길이는 고정한다.
function chain(root: Point, target: Point, upper: number, lower: number, bend: number, tile: number): Chain {
  'worklet';
  const dx = target[0] - root[0],
    dy = target[1] - root[1];
  const reach = Math.max(0.001, Math.sqrt(dx * dx + dy * dy));
  // 실제로 닿는 범위에서만 뼈를 굽힌다. 지지하는 다리의 가동 범위는 먼저 골반 높이에 반영한다.
  const d = Math.min(upper + lower - 0.05, Math.max(Math.abs(upper - lower) + 0.05, reach));
  const u = dx / reach,
    v = dy / reach;
  const along = (d * d + upper * upper - lower * lower) / (2 * d);
  const across = bend * Math.sqrt(Math.max(0, upper * upper - along * along));
  const joint = offset(root, along * u + across * v, along * v - across * u);
  const end = offset(root, d * u, d * v);
  const skin: Sprite = {
    ...piece(tile, root),
    limb: { joint, end, upper, lower },
  };
  return { skin, end, forearmAngle: Math.atan2(joint[0] - end[0], end[1] - joint[1]) };
}

function isSecondActivity(cel: number) {
  'worklet';
  return (cel >= 20 && cel <= 23) || (cel >= 28 && cel <= 30);
}

function seatAt(cel: number, friend: FriendId) {
  'worklet';
  if (cel === -1) return floorPlans[friend].startsSeated ? 1 : 0;
  if (cel < 10) return 0;
  if (friend === 'deoksu') return 0;
  if (cel < 16) return smooth((cel - 9) / 6);
  if (friend === 'boksil') return isSecondActivity(cel) ? 1 : 0;
  return 1;
}

function gestureAt(cel: number) {
  'worklet';
  if (cel >= 16 && cel <= 19) return (cel - 16) / 3;
  if (cel >= 20 && cel <= 23) return (cel - 20) / 3;
  if (cel >= 24 && cel <= 27) return (cel - 23.5) / 3;
  if (cel >= 28 && cel <= 30) return (cel - 27.5) / 3;
  return 0;
}

// 내려놓은 물건은 손에서 방 좌표로 소유권을 넘긴다. 다시 집을 때도 같은 손잡이에서 시작한다.
const parkedItems: Partial<Record<FriendId, Sprite[]>> = {
  boksoon: [
    piece(teaTile.kettle, teaTable.kettle),
    piece(teaTile.cup, teaTable.cup),
  ],
  deoksu: [
    { tile: 9, x: 18, y: -90, angle: -0.04, heightScale: 0.18 },
    { tile: 10, x: 44, y: -115, angle: 0 },
  ],
  dodam: [
    { tile: 9, x: 41, y: -34, angle: 1.43, fanOpen: 0.06 },
    { tile: 10, x: -45, y: -8, angle: 0 },
  ],
};
export function roomItems(friend: FriendId, held: number) {
  'worklet';
  return (parkedItems[friend] ?? []).filter((item) => item.tile !== held);
}

function human(
  friend: FriendId,
  state: RouteState,
  sit: number,
  gesture: number,
  gaitWeight: number,
  seconds: number,
  dialogue: DialogueMotion,
) {
  'worklet';
  const goblin = friend === 'dodam',
    grandma = friend === 'boksoon';
  const gait = state.gait;
  const walk = Math.sin(tau * gait) * gaitWeight;
  const support = Math.cos(2 * tau * gait) * gaitWeight;
  const active = state.cel >= 16;
  const actionCel = active ? state.cel : state.nextCel;
  const second = isSecondActivity(actionCel);
  const activityAmount =
    active && state.nextCel >= 16 ? 1 : active ? 1 - state.blend : state.nextCel >= 16 ? state.blend : 0;
  const reading = friend === 'deoksu' && !second ? activityAmount : 0;
  const watering = friend === 'deoksu' && second ? activityAmount : 0;
  const tea = grandma && active ? teaPose(state.previousCel, state.cel, state.beatProgress) : undefined;
  const breath = Math.sin(seconds * 1.6);
  // 먼저 상체로 균형을 잡고, 엉덩이가 뒤로 빠져 걸상에 닿은 뒤 상체를 세운다.
  const fold = Math.sin(Math.PI * sit);
  const shelfReach =
    state.item >= 0 ? smooth(state.pickupTime / 360) * (1 - smooth((state.pickupTime - 580) / 540)) : 0;
  const shelfLean = goblin && second ? -0.26 : 0.43;
  const lean =
    0.025 +
    shelfLean * shelfReach +
    0.255 * fold +
    (tea?.lean ?? 0) +
    watering * (0.17 + 0.25 * gesture) +
    0.035 * reading +
    0.018 * walk;
  const seatX = goblin ? -8 : -34,
    seatY = goblin ? -32 : -75;
  const hip: Point = [
    mix(-3, seatX, sit) + walk * 1.6 + (goblin && second ? -4 : 5) * shelfReach,
    mix(goblin ? -81 : -128, seatY, sit) +
      support * 1.65 +
      watering * 6 +
      (goblin ? (second ? 3 : 0) : 10) * shelfReach,
  ];
  const thigh = goblin ? 37 : 59,
    shin = goblin ? 39 : 62;
  const leftStride = footstep(friend, state, 0, goblin ? 13 : 12);
  const rightStride = footstep(friend, state, 1, goblin ? 13 : 12);
  for (const far of [false, true]) {
    const stride = far ? rightStride : leftStride;
    const dx = (far ? 11 : -5) + stride.x - hip[0] - (far ? 8 : -5);
    const height = Math.sqrt(Math.max(0, (thigh + shin - 1.3) ** 2 - dx * dx));
    hip[1] = Math.max(hip[1], (far ? -12 : -9) + stride.y + 2 - height);
  }
  const neck = offset(hip, 3, goblin ? -49 : -72, lean);
  const shoulder = offset(neck, goblin ? -26 : -29, goblin ? 19 : 23, lean);
  function leg(far: boolean) {
    'worklet';
    const stride = far ? rightStride : leftStride;
    const base = offset(hip, far ? 8 : -5, -2);
    const ankle: Point = [(far ? 11 : -5) + stride.x, (far ? -12 : -9) + stride.y];
    const leg = chain(base, ankle, thigh, shin, 1, far ? 34 : 33);
    if (goblin && sit > 0) {
      // 바닥에 앉을 때 두 무릎은 바깥으로 열고 발목은 몸 안쪽에 포갠다.
      const tuck = smooth(sit);
      const joint = leg.skin.limb!.joint;
      const knee: Point = [mix(joint[0], far ? 17 : -24, tuck), mix(joint[1], far ? -23 : -22, tuck)];
      const foot: Point = [mix(leg.end[0], far ? -2 : 3, tuck), mix(leg.end[1], far ? -14 : -13, tuck)];
      leg.end = foot;
      leg.skin.limb!.joint = knee;
      leg.skin.limb!.end = foot;
    }
    const footAngle = stride.roll + (goblin ? sit * (far ? 0.13 : -0.22) : 0);
    return [leg.skin, piece(far ? 16 : 7, leg.end, footAngle)];
  }
  const farLeg = leg(true),
    nearLeg = leg(false);
  const armA = goblin ? 30 : 40,
    armB = goblin ? 28 : 41;
  const resting = offset(shoulder, 10, armA + armB - 4);
  const lap: Point = grandma ? [-5, -77] : [goblin ? 17 : 10, hip[1] - (goblin ? 8 : 26)];
  let grip: Point = [
    mix(resting[0], lap[0], sit) + walk * 18,
    mix(resting[1], lap[1], sit) - 3 * Math.abs(walk),
  ];
  if (grandma && state.walking) {
    const swing = 0.20 * walk;
    const elbow = offset(shoulder, 0, armA, 0.10 - swing);
    const swingHand = offset(elbow, 2, armB + 2, -0.22 - swing);
    grip = [mix(grip[0], swingHand[0], gaitWeight), mix(grip[1], swingHand[1], gaitWeight)];
  }
  let item = -1,
    itemAngle = 0,
    itemScale = 1;
  if (tea) {
    if (state.cue === propCue.liftKettle || state.cue === propCue.pour) {
      item = teaTile.kettle;
      itemAngle = state.cue === propCue.pour ? -0.6 * state.value : 0;
    } else if (state.cue === propCue.liftCup) {
      item = teaTile.cup;
      itemAngle = -0.56 * tea.tip;
    }
  } else if (state.item >= 0) {
    const rest = parkedItems[friend]![state.item - 9];
    const reach = smooth(state.pickupTime / 460);
    const lift = smooth((state.pickupTime - 460) / 500);
    let working: Point;
    if (goblin) {
      working = [second ? 20 : 26 - 8 * gesture, neck[1] + (second ? 35 : 29) - gesture * (second ? 10 : 19)];
      itemAngle = second ? -0.08 * gesture : -0.8 + 0.36 * gesture + 0.18 * Math.sin(seconds * 4) * gesture;
    } else {
      working = [
        second ? 40 + gesture * 5 : 23 + 3 * gesture,
        second ? hip[1] + 9 + gesture * 6 : neck[1] + 55 - gesture * 12,
      ];
      itemAngle = second ? 0.62 * gesture : -0.05 + 0.065 * gesture;
    }
    grip = [
      mix(mix(grip[0], rest.x, reach), working[0], lift),
      mix(mix(grip[1], rest.y, reach), working[1], lift),
    ];
    if (state.pickupTime >= 460) item = state.item;
    itemAngle = mix(rest.angle, itemAngle, lift);
  } else {
    const raised = Math.min(1, dialogue.wave + dialogue.apple);
    grip = [
      mix(grip[0], shoulder[0] + 32, raised) + dialogue.wave * 5 * Math.sin(seconds * 5),
      mix(grip[1], shoulder[1] - 2, raised) - 21 * dialogue.wave,
    ];
    if (dialogue.apple > 0) {
      item = 18;
      itemScale = dialogue.apple;
    }
  }
  const farShoulder = offset(neck, goblin ? 17 : 23, goblin ? 15 : 20, lean);
  const farWrist: Point = [
    mix(farShoulder[0] + 4 - walk * 15, hip[0] + 34, sit),
    mix(farShoulder[1] + armA + armB - 7, hip[1] - 13, sit),
  ];
  if (grandma) {
    const farRest = offset(farShoulder, 0, armA + armB - 5, 0.19 * walk);
    farWrist[0] = mix(farRest[0], hip[0] + 40, sit);
    farWrist[1] = mix(farRest[1], hip[1] - 1, sit);
  }
  const headAngle =
    0.035 +
    0.009 * breath +
    0.018 * walk +
    0.09 * fold +
    (tea?.gaze ?? 0) +
    reading * 0.2 +
    watering * 0.21 -
    0.04 * dialogue.relax;
  const headAt = tea ? offset(neck, 3 * tea.sip, 9 * tea.sip) : neck;
  const farHandScale = 1 - 0.22 * (tea?.closed ?? 0);
  const farHandAngle = tea ? tea.wrist + itemAngle * 0.45 : 0;
  if (tea) {
    // 입술에 닿은 잔의 가장자리를 축으로 기울인다. 손잡이는 잔과 함께 원호를 따른다.
    const lips = offset(headAt, 14, -23, headAngle);
    const atLips = offset(lips, 16.5, 10.5, itemAngle);
    const hand: Point = [mix(tea.grip[0], atLips[0], tea.sip), mix(tea.grip[1], atLips[1], tea.sip)];
    const wrist = offset(hand, -3 * farHandScale, -5 * farHandScale, farHandAngle);
    farWrist[0] = mix(farWrist[0], wrist[0], tea.reach);
    farWrist[1] = mix(farWrist[1], wrist[1], tea.reach);
  }
  if (reading || (goblin && active && second)) {
    // 펼친 신문과 종이배를 양손으로 받친다.
    const span = reading ? 42 : 23;
    const hold = smooth((state.pickupTime - 460) / 500);
    farWrist[0] = mix(farWrist[0], grip[0] - span, hold);
    farWrist[1] = mix(farWrist[1], grip[1] - 5, hold);
  } else if (watering) {
    farWrist[0] = mix(farWrist[0], hip[0] + 19, watering);
    farWrist[1] = mix(farWrist[1], hip[1] + 20, watering);
  }
  // 무릎에 얹은 먼팔은 앞쪽으로 향해 화면에서는 전완이 짧게 보인다.
  const restLength = grandma ? mix(armB, 30, sit) : armB;
  const farLength = mix(restLength, armB, tea?.reach ?? 0);
  const farArm = chain(farShoulder, farWrist, armA, farLength, grandma ? -1 : 1, 32);
  farArm.skin.limb!.lower = armB;
  if (tea && tea.lift > 0) {
    // 팔꿈치를 옆구리 가까이에 두고, 고개가 마지막 거리를 다가가 잔과 만난다.
    const elbow = farArm.skin.limb!.joint;
    farArm.skin.limb!.joint = [mix(elbow[0], farShoulder[0] + 9, tea.lift),
      mix(elbow[1], farShoulder[1] + 19, tea.lift)];
  }
  if (reading || (goblin && sit > 0.01) || watering) {
    const brace = reading || (goblin ? sit : watering);
    const joint = farArm.skin.limb!.joint;
    // 반대편 팔꿈치는 몸 옆에 두고 앞쪽으로 굽힌다. 어깨보다 뒤로 솟지 않는다.
    farArm.skin.limb!.joint = [
      mix(joint[0], farShoulder[0] + 11, brace),
      mix(joint[1], farShoulder[1] + armA * 0.8, brace),
    ];
  }
  const holdingTea = !!tea && item >= 0;
  const carrying = item >= 0 && !holdingTea;
  const handAngle = carrying ? -0.7 : -0.07 - 0.85 * dialogue.wave;
  const wrist = offset(grip, -3, -5, handAngle);
  const nearArm = chain(shoulder, wrist, armA, armB, -1, 31);
  const actualGrip = holdingTea
    ? offset(farArm.end, 3 * farHandScale, 5 * farHandScale, farHandAngle)
    : offset(nearArm.end, 3, 5, handAngle);
  const freeWrist = Math.max(-1.25, Math.min(0.55, nearArm.forearmAngle * 0.72));
  const trunk = piece(1, hip, lean);
  const rearAngle = mix(farArm.forearmAngle * 0.6, farHandAngle, tea?.reach ?? 0);
  const rearHand = piece((tea?.closed ?? 0) > 0.5 ? 17 : 13, farArm.end, rearAngle);
  rearHand.scale = farHandScale;
  const folded = goblin ? smooth((sit - 0.52) / 0.48) : 0;
  const parked = state.item >= 0 ? parkedItems[friend]![state.item - 9] : undefined;
  const thickness = mix(parked?.heightScale ?? 1, 1, smooth((state.pickupTime - 460) / 500));
  const itemSprite: Sprite = {
    ...piece(item >= 0 ? item : 24, actualGrip, itemAngle),
    scale: itemScale,
    heightScale: thickness,
  };
  if (goblin && item === 9)
    itemSprite.fanOpen = mix(0.06, 0.65 + 0.34 * gesture, smooth((state.pickupTime - 460) / 500));
  const hand = piece(carrying ? 8 : 4, nearArm.end,
    carrying ? handAngle : mix(freeWrist, nearArm.forearmAngle + 0.15 * Math.sin(seconds * 5), dialogue.wave));
  const splitSleeve = grandma && sit > 0.85;
  const farUpper = splitSleeve ? { ...farArm.skin, sleeve: 'upper' as const } : farArm.skin;
  const farHands: Sprite[] = [rearHand];
  if (holdingTea) {
    farHands.push(itemSprite, { ...piece(teaTile.fingers, farArm.end, rearAngle), scale: farHandScale });
  }
  const paper = reading > 0 && item === 9;
  const frontHands: Sprite[] = [];
  if (splitSleeve) frontHands.push({ ...farArm.skin, sleeve: 'lower' }, ...farHands);
  frontHands.push(nearArm.skin);
  if (item >= 0 && !holdingTea) frontHands.push(itemSprite);
  if (paper) frontHands.push(rearHand);
  frontHands.push(hand);
  return {
    hand: actualGrip,
    closedEyes: (tea?.sip ?? 0) * 0.95,
    pieces: [
      ...farLeg, ...nearLeg,
      ...(goblin ? [{ ...piece(39, hip), scale: folded }] : []),
      farUpper,
      ...(splitSleeve || paper ? [] : farHands),
      trunk, piece(0, headAt, headAngle),
      ...frontHands,
    ],
    objectAngle: itemAngle,
    held: item,
  };
}

type PawStep = ReturnType<typeof dogPawStep>;

function standingPaw(front: boolean, far: boolean, step: PawStep): Point {
  'worklet';
  return [(front ? 39 : -36) + (far ? 8 : -2) + step.x, (far ? -12 : -8) + step.y];
}

function dogAnkle(front: boolean, step: PawStep, paw: Point) {
  'worklet';
  const upper = front ? 24 : 30, lower = front ? 29 : 24, pastern = front ? 14 : 17;
  // 발이 앞에 닿을 때는 발목이 발가락 뒤에, 땅을 밀 때는 앞에 온다.
  const pitch = Math.max(-0.65, Math.min(0.94, (front ? 0.04 : 0.35) + 0.022 * step.x - 0.65 * step.roll));
  return { upper, lower, pastern, pitch, at: offset(paw, 0, -pastern, -pitch) };
}

function animal(
  friend: FriendId,
  state: RouteState,
  sit: number,
  gesture: number,
  gaitWeight: number,
  seconds: number,
  dialogue: DialogueMotion,
) {
  'worklet';
  const dog = friend === 'boksil',
    second = isSecondActivity(state.cel);
  const nap = dog && second ? gesture : 0,
    sniff = dog && !second ? gesture : 0;
  const groom = !dog && !second ? gesture : 0,
    catchLeaf = !dog && second ? gesture : 0;
  const phase = state.gait * tau;
  const travellingDog = dog ? gaitWeight : 0;
  const hipLift = Math.cos(2 * phase - 0.45);
  const shoulderLift = Math.cos(2 * phase - 2.10);
  const rump: Point = [
    -30 + (dog ? 0.6 : 2) * gaitWeight * Math.sin(phase),
    mix(dog ? -62 : -67, -30, sit) + 9 * nap - gaitWeight * (dog ? 3.5 * hipLift : 1.7 * Math.cos(2 * phase)),
  ];
  const tilt = -0.04 - 0.48 * sit + nap * 0.6 + sniff * 0.5 +
    (dog ? travellingDog * (3.5 * hipLift - 3.0 * shoulderLift) / 66 : 0.015 * gaitWeight * Math.sin(phase));
  const chest = offset(rump, 66, -1, tilt);

  if (dog && sit < 1 && sniff < 1) {
    // 선 자세의 높이는 네 발목이 모두 닿는 범위로 정한다. 지지하는 발을 끌어올리지 않는다.
    let drop = 0;
    for (const front of [false, true]) {
      for (const far of [false, true]) {
        const stride = dogPawStep(state, front, far);
        const baseX = front ? chest[0] + (far ? 5 : -1) : rump[0] + (far ? 6 : 0);
        const baseY = front ? chest[1] + 5 : rump[1] + 1;
        const ankle = dogAnkle(front, stride, standingPaw(front, far, stride));
        const reach = ankle.upper + ankle.lower - 0.1;
        const height = Math.sqrt(Math.max(0, reach * reach - (ankle.at[0] - baseX) ** 2));
        drop = Math.max(drop, ankle.at[1] - baseY - height);
      }
    }
    drop *= 1 - smooth(Math.max(sit, sniff));
    rump[1] += drop;
    chest[1] += drop;
  }
  const neck = offset(rump, 75, -12, tilt);
  neck[0] += sniff * 5 + nap * 3 + travellingDog * (3.0 + 1.5 * Math.sin(2 * phase - 1.5));
  neck[1] += sniff * 10 + nap * 12 + travellingDog * (4.5 + 1.1 * shoulderLift);
  const nod =
    0.02 +
    travellingDog * (0.18 + 0.042 * Math.sin(2 * phase - 1.4)) +
    sniff * (0.56 + 0.035 * Math.sin(seconds * 5)) +
    nap * 0.27 +
    groom * 0.2 -
    catchLeaf * 0.15 +
    0.011 * Math.sin(seconds * 1.8);
  function leg(front: boolean, far: boolean) {
    'worklet';
    // 뒷발이 먼저 들리고 같은 쪽 앞발이 뒤따르는 네 박자 걸음.
    const phaseOffset = (far ? 1 : 0) + (front ? 0.45 : 0);
    const stride = dog ? dogPawStep(state, front, far) : footstep(friend, state, phaseOffset, front ? 9 : 7);
    const root = front ? offset(chest, far ? 5 : -1, 5) : offset(rump, far ? 6 : 0, 1);
    const lift = front && !far ? Math.max(groom, catchLeaf, dialogue.wave, dialogue.apple) : 0;
    const paw = standingPaw(front, far, stride);
    if (front) {
      paw[0] += nap * (far ? 21 : 29) + sniff * 5;
      if (lift > 0) {
        const cheek = offset(neck, 21, -14, nod);
        const reachX = catchLeaf > 0 ? 78 : cheek[0];
        const reachY = catchLeaf > 0 ? -78 : cheek[1];
        paw[0] = mix(paw[0], reachX, lift);
        paw[1] = mix(paw[1], reachY, lift);
      }
    } else {
      paw[0] += 9 * sit + nap * 10;
    }
    const bone = chain(
      root,
      paw,
      front ? 32 : 35,
      front ? 35 : 36,
      front ? -1 : 1,
      front ? (far ? 32 : 31) : far ? 34 : 33,
    );
    const tuck = front ? nap : Math.max(nap, sit * 0.9);
    if (tuck > 0) {
      const elbow = bone.skin.limb!.joint;
      const restX = front ? chest[0] - 12 : rump[0] + 18;
      const restY = front ? -14 : -20;
      bone.skin.limb!.joint = [mix(elbow[0], restX, tuck), mix(elbow[1], restY, tuck)];
      const pawX = front ? neck[0] + (far ? 14 : 18) : rump[0] + (far ? 15 : 6);
      const folded: Point = [mix(bone.end[0], pawX, tuck), mix(bone.end[1], far ? -12 : -8, tuck)];
      bone.end = folded;
      bone.skin.limb!.end = folded;
    }
    if (dog) {
      const blend = 1 - smooth(Math.max(sit, lift, sniff));
      if (blend > 0) {
        // 앞다리의 팔꿈치는 가슴 밑에, 뒷다리의 무릎은 앞쪽에 둔다.
        // 발을 딛는 동안에도 뒷발목은 발가락보다 뒤에 남는다.
        const { at, upper, lower, pastern, pitch } = dogAnkle(front, stride, paw);
        const leg = chain(root, at, upper, lower, front ? -1 : 1, bone.skin.tile);
        const reached = offset(leg.end, 0, pastern, -pitch);
        const restingJoint = bone.skin.limb!.joint;
        const restingAnkle: Point = [
          mix(restingJoint[0], bone.end[0], lower / (lower + pastern)),
          mix(restingJoint[1], bone.end[1], lower / (lower + pastern)),
        ];
        const between = (a: Point, b: Point): Point => [mix(a[0], b[0], blend), mix(a[1], b[1], blend)];
        const knee = between(restingJoint, leg.skin.limb!.joint);
        const hock = between(restingAnkle, leg.end);
        const end = between(bone.end, reached);
        bone.skin.limb = { joint: knee, hock, end, upper, lower, pastern };
        bone.end = end;
      }
    }
    const angle = stride.roll * 0.45 - lift * (catchLeaf > 0 ? 0.5 : 1.15);
    const foot = piece((front ? 5 : 8) + (far ? 9 : 0), bone.end, angle);
    if (!dog) return { pieces: [bone.skin, foot], foot };
    const limb = bone.skin.limb!;
    const ankle: Point = limb.hock ?? [
      mix(limb.joint[0], bone.end[0], 0.66), mix(limb.joint[1], bone.end[1], 0.66),
    ];
    const skin = { ...piece((front ? 39 : 41) + (far ? 1 : 0), root),
      pawSkin: { points: [root, limb.joint, ankle, bone.end], roll: angle, foreleg: front } };
    return { pieces: [skin], foot };
  }
  const rearFar = leg(false, true),
    frontFar = leg(true, true),
    rearNear = leg(false, false),
    frontNear = leg(true, false);
  const tail = piece(
    2,
    offset(rump, -12, -3, tilt),
    -0.19 - nap * 0.62 + Math.sin(seconds * (dog ? 3.3 : 1.9)) * (dog ? 0.14 : 0.09) * (1 - 0.85 * nap),
  );
  const snout = piece(0, neck, nod);
  const hand = offset([frontNear.foot.x, frontNear.foot.y], 8, -3, frontNear.foot.angle);
  const apple = { ...piece(18, hand), scale: dialogue.apple };
  return {
    hand,
    objectAngle: 0,
    closedEyes: 0,
    held: -1,
    pieces: [
      tail, ...rearFar.pieces, ...frontFar.pieces,
      piece(1, offset(rump, 31, -1, tilt), tilt),
      ...rearNear.pieces,
      ...(dog ? [piece(19, offset(neck, -5, 4 - 7 * nap, nod), tilt + nap * 0.85)] : []),
      frontNear.pieces[0],
      snout,
      ...(dog ? [] : [frontNear.foot]),
      apple,
    ],
  };
}

export function companionFrame(friend: FriendId, s: RouteState, seconds: number, dialogue: DialogueMotion) {
  'worklet';
  if (s.turning) {
    // 체중을 한 발에 싣고 정면을 지나 반대발을 놓는 원화. 몸의 모든 부위가 같은 방향을 본다.
    const t = s.turn;
    const travel = t < 0.5 ? t * 2 : (1 - t) * 2;
    const angle = Math.min(3, Math.floor(travel * 4));
    const mirror = t < 0.5 ? s.facing === -1 : s.facing === 1;
    const pivot = piece(35 + angle, [0, -1.8 * Math.sin(Math.PI * t) ** 2]);
    return { hand: [0, 0] as Point, objectAngle: 0, held: -1, pieces: [pivot], mirror };
  }
  const seat = curve(
    seatAt(s.previousCel, friend),
    seatAt(s.cel, friend),
    seatAt(s.nextCel, friend),
    seatAt(s.afterCel, friend),
    s,
  );
  const gesture = curve(
    gestureAt(s.previousCel),
    gestureAt(s.cel),
    gestureAt(s.nextCel),
    gestureAt(s.afterCel),
    s,
  );
  const steps = floorPlans[friend].steps;
  const edge = Math.min(s.progress, 1 - s.progress) * steps;
  const weight = s.walking ? Math.min(1, edge * 3) : 0;
  const animalBody = friend === 'boksil' || friend === 'hodam';
  const frame = animalBody
    ? animal(friend, s, seat, gesture, weight, seconds, dialogue)
    : human(friend, s, seat, gesture, weight, seconds, dialogue);
  // 눈꺼풀만 같은 얼굴 위에 덧그린다. 낮잠을 자는 동안에는 눈을 감고 있는다.
  const headIndex = frame.pieces.findIndex((part) => part.tile === 0);
  const head = frame.pieces[headIndex];
  const blinkTime = (seconds + floorPlans[friend].delay / 1000) % 4.3;
  const blink = blinkTime < 0.22 ? Math.sin((Math.PI * blinkTime) / 0.22) ** 2 : 0;
  const resting = friend === 'boksil' && isSecondActivity(s.cel);
  const eyelid = Math.round(6 * Math.max(blink, frame.closedEyes, resting ? gesture : 0));
  frame.pieces.splice(headIndex + 1, 0, { ...head, tile: eyelid > 0 ? 24 + eyelid : 24 });
  return { ...frame, mirror: s.facing === -1 };
}
