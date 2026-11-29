import type { FriendId } from './conversation';
import { dogWalkDistance, floorAt, floorPlans, sampleRoute } from './idleActivities';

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
    y: floorAt(footProgress) - floorAt(state.progress) - lift * rise,
    roll: rise * (0.24 - 0.5 * t),
  };
}

// 뒷발, 같은 쪽 앞발, 반대쪽 뒷발, 반대쪽 앞발 순서로 옮긴다.
// 발이 공중에 있는 구간에서만 다음 지지점으로 이동한다.
export function dogPawStep(state: State, front: boolean, far: boolean) {
  'worklet';
  if (!state.walking) return { x: 0, y: 0, roll: 0 };
  const plan = floorPlans.boksil;
  const cycles = plan.steps / 2;
  const phase = (state.facing === 1 ? state.walkTime : 1 - state.walkTime) * cycles;
  const offset = (far ? 0.5 : 0) + (front ? 0.14 : 0);
  const index = Math.floor(phase - offset);
  const start = index + offset;
  const swing = 0.35;
  const stance = 1 - swing;
  const from = index <= 0 ? 0 : dogWalkDistance((start - stance / 2) / cycles);
  let to = dogWalkDistance((start + swing + stance / 2) / cycles);
  if (index < 0) to = 0;
  if (index === cycles - 1) to = 1;
  const t = Math.min(1, Math.max(0, (phase - start) / swing));
  const at = from + (to - from) * smooth(t);
  const body = state.facing === 1 ? state.progress : 1 - state.progress;
  const foot = state.facing === 1 ? at : 1 - at;
  const arc = Math.sin(Math.PI * t) ** 2;
  const lift = Math.min(1, (to - from) * cycles) * (front ? 9.5 : 8);
  return {
    x: (at - body) * (plan.stop - plan.home),
    y: floorAt(foot, 'boksil') - floorAt(state.progress, 'boksil') - lift * arc,
    roll: arc * (1.05 - 1.38 * t),
  };
}
