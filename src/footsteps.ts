import type { FriendId } from './conversation';
import { boundWalkDistance, floorAt, floorPlans, sampleRoute } from './idleActivities';

type State = ReturnType<typeof sampleRoute>;
export function smooth(t: number) {
  'worklet';
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

// 각 발의 착지점을 방 바닥에 먼저 정한다. 발을 딛고 있는 동안에는 몸만 그 위를 지나간다.
export function footstep(friend: FriendId, state: State, offset: number, lift: number) {
  'worklet';
  if (!state.walking) return { x: 0, y: 0, roll: 0 };
  const plan = floorPlans[friend],
    n = plan.steps;
  const travel = state.facing === 1 ? state.progress : 1 - state.progress;
  const at = travel * n;
  const index = Math.floor((at - offset) / 2);
  const begin = 2 * index + offset;
  const end = Math.min(n, begin + 1);
  const previous = begin < 2 ? 0 : begin >= n ? n : Math.min(n, begin - 0.5);
  const landing = begin < 0 ? 0 : begin + 2 >= n ? n : begin + 1.5;
  const t = begin < 0 ? 1 : Math.max(0, Math.min(1, (at - begin) / Math.max(0.001, end - begin)));
  const travelFoot = previous + (landing - previous) * smooth(t);
  const footProgress = state.facing === 1 ? travelFoot / n : 1 - travelFoot / n;
  const rise = Math.sin(Math.PI * t) ** 2;
  return {
    x: ((travelFoot - at) * (plan.stop - plan.home)) / n,
    y: floorAt(footProgress, friend) - floorAt(state.progress, friend) - lift * rise,
    roll: rise * (0.24 - 0.5 * t),
  };
}

// 한 번 뛸 때 앞발이 먼저 접히고, 뒷발이 땅을 밀면 네 발이 함께 뜬다.
function pulse(t: number, start: number, end: number) {
  'worklet';
  if (t <= start || t >= end) return 0;
  return Math.sin(Math.PI * (t - start) / (end - start)) ** 2;
}

export function pairedBound(friend: 'boksil' | 'hodam', state: State) {
  'worklet';
  const plan = floorPlans[friend];
  const count = plan.steps / 2;
  const travel = state.facing === 1 ? state.walkTime : 1 - state.walkTime;
  const cycle = state.walking ? travel * count : 0;
  const index = Math.min(count - 1, Math.floor(cycle));
  const t = cycle - index;
  const from = boundWalkDistance(index / count);
  const to = boundWalkDistance((index + 1) / count);
  const strength = Math.min(1, (to - from) * count);
  const height = strength * (20 * pulse(t, 0.12, 0.82) - 5 * pulse(t, 0, 0.24) - 4 * pulse(t, 0.63, 0.98));
  const pitch = strength * (-0.14 * pulse(t, 0.06, 0.41) + 0.13 * pulse(t, 0.46, 0.84));

  function pair(front: boolean) {
    'worklet';
    if (!state.walking) return { x: 0, y: 0, roll: 0, lift: 0 };
    const takeoff = front ? 0.10 : 0.28;
    const landing = front ? 0.64 : 0.82;
    // 발이 떠 있는 동안에만 다음 착지점으로 옮긴다.
    const swing = Math.min(1, Math.max(0, (t - takeoff) / (landing - takeoff)));
    const at = from + (to - from) * smooth(swing);
    const foot = state.facing === 1 ? at : 1 - at;
    const clearance = pulse(t, takeoff, landing) * strength;
    const lift = (front ? 26 : 30) * clearance;
    return {
      x: state.facing * (foot - state.progress) * (plan.stop - plan.home),
      y: floorAt(foot, friend) - floorAt(state.progress, friend) - lift,
      roll: clearance * (0.87 - 1.22 * swing),
      lift,
    };
  }
  const front = pair(true), hind = pair(false);
  // 몸이 솟을 때 꼬리가 조금 늦게 따라오고, 앞발을 디딜 때 한 번 더 올라간다.
  const tailSwing = strength * (-0.16 * pulse(t, 0.09, 0.51) + 0.20 * pulse(t, 0.49, 0.95));
  return { height, pitch, tailSwing, clearance: Math.min(front.lift, hind.lift), front, hind };
}
