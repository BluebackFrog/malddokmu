import type { FriendId } from './conversation';

// 0~7은 하나의 보행 주기다. 8~15는 멈추고 몸을 낮추는 순서, 16부터는 도착 후의 생활 동작이다.
const stand = 8;
const front = 9;
const seated = 15;
export const dialogueCel = -1;
export const floor = 330;
export const destinationFloor = 304;
// 바닥에서 잰 복순의 걸상 높이. 걸상 그림과 착석 자세가 같은 기준을 쓴다.
export const boksoonStoolHeight = 67;

// 걸상의 앞쪽 바닥을 지나 마지막 발을 디딜 때 안쪽으로 접근한다. 돌아올 때도 같은 길을 쓴다.
export function floorAt(progress: number, friend?: FriendId): number {
  'worklet';
  if (friend === 'boksil' || friend === 'boksoon') return floor + (destinationFloor - floor) * progress;
  const t = Math.max(0, (progress - 0.65) / 0.35);
  const approach = t * t * (3 - 2 * t);
  return floor + 6 * Math.sin(Math.PI * progress) - (floor - destinationFloor) * approach;
}

export const stageWidth = 480;
export const stageHeight = 352;

export const activityCue = { none: 0, kneePat: 1, leaf: 5 } as const;
type Cue = typeof activityCue[keyof typeof activityCue];
type Facing = -1 | 1;
type PivotView = 0 | 1 | 2 | 3;
type Beat = {
  until: number; cel: number; from: number; to: number; facing: Facing;
  pivotView?: PivotView;
  greetingView?: PivotView;
  prop?: { tile: number; start: number; end: number };
  boundWalk?: boolean; walking: boolean; cue: Cue; startValue: number; endValue: number;
};
type FloorPlan = {
  home: number; stop: number; leftward: boolean; steps: number; stepMs: number;
  startsSeated: boolean; dialogueScale: number; delay: number;
};

export const floorPlans: Record<FriendId, FloorPlan> = {
  boksoon: { home: 138, stop: 330, leftward: false, steps: 8, stepMs: 460, startsSeated: false, dialogueScale: .81, delay: 4700 },
  deoksu: { home: 130, stop: 321, leftward: true, steps: 7, stepMs: 385, startsSeated: false, dialogueScale: .81, delay: 5100 },
  boksil: { home: 108, stop: 298, leftward: false, steps: 8, stepMs: 260, startsSeated: true, dialogueScale: .61, delay: 4200 },
  hodam: { home: 128, stop: 327, leftward: true, steps: 8, stepMs: 405, startsSeated: true, dialogueScale: .62, delay: 4500 },
  dodam: { home: 132, stop: 319, leftward: false, steps: 6, stepMs: 355, startsSeated: false, dialogueScale: .72, delay: 4800 },
};

type Gesture = [cel: number, ms: number, cue?: Cue, from?: number, to?: number];
const { kneePat, leaf } = activityCue;

const activities: Record<FriendId, [Gesture[], Gesture[]]> = {
  boksoon: [
    [[16, 1200], [16, 900, kneePat, 0.8], [16, 3300], [16, 900, kneePat, 0.7], [16, 1500]],
    [[16, 1900], [16, 900, kneePat, 0.75], [16, 2250]],
  ],
  deoksu: [
    [[16,550],[24,150],[17,550],[25,150],[18,1550],[26,140],[19,950],[26,140],[18,1250],[25,150],[17,450],[24,150],[16,480]],
    [[10,150],[11,200],[12,150],[13,230],[20,600],[28,160],[21,450],[29,180],[22,1400],[29,180],[21,400],[28,160],[20,450],[13,200],[12,150],[11,170],[10,130]],
  ],
  boksil: [
    [[16,340],[24,120],[17,260],[25,145],[18,430],[26,140],[19,920],[26,120],[18,400],[25,130],[17,260],[24,130],[16,350]],
    [[20,550],[28,145],[21,540],[29,155],[22,600],[30,180],[23,3200],[30,180],[22,450],[29,145],[21,450],[28,145],[20,400]],
  ],
  hodam: [
    [[16,350],[24,130],[17,320],[25,150],[18,380],[26,160],[19,600],[26,160],[18,410],[25,150],[17,250],[24,130],[16,350]],
    [[20,520,leaf,0,.20],[28,135,leaf,.20,.28],[21,410,leaf,.28,.53],[29,145,leaf,.53,.68],[22,300,leaf,.68,.84],
      [30,145,leaf,.84,1],[23,1250,leaf,1,1],[30,145,leaf,1,1.08],[22,300,leaf,1.08,1.32],[29,145,leaf,1.32,1.45],[21,380,leaf,1.45,2],[28,135],[20,420]],
  ],
  dodam: [
    [[16,420],[24,130],[17,420],[25,150],[18,420],[26,130],[19,310],[26,130],[18,250],[26,130],[19,300],[26,130],[18,420],[25,150],[17,380],[24,130],[16,420]],
    [[20,700],[28,180],[21,740],[29,170],[22,800],[30,170],[23,1500],[30,170],[22,620],[29,170],[21,450],[28,170],[20,340]],
  ],
};

function makeTrack(friend: FriendId): Beat[] {
  const plan = floorPlans[friend];
  const track: Beat[] = [];
  let time = 0;
  let at = 0;
  let facing: Facing = 1;

  function add(cel: number, ms: number, to = at, cue: Cue = activityCue.none, startValue = 0, endValue = startValue) {
    time += ms;
    track.push({ until: time, cel, from: at, to, facing, walking: at !== to, cue, startValue, endValue });
    at = to;
  }
  function lower(rising: boolean) {
    const poses = rising ? [seated,14,13,12,11,10,stand] : [stand,10,11,12,13,14,seated];
    for (const pose of poses) add(pose, 115);
  }
  function walk(outbound: boolean) {
    const count = plan.steps * 4;
    for (let i = 0; i < count; i++) {
      const progress = (i + 1) / count;
      add(i % 8, plan.stepMs / 4, outbound ? progress : 1 - progress);
      if (friend === 'boksil' || friend === 'hodam') track[track.length - 1].boundWalk = true;
    }
    add(stand, 230);
  }
  function turnAround(next: Facing) {
    // 도담이는 걸을 때부터 얼굴이 반쯤 정면이라 같은 각도에서 회전을 시작한다.
    const views = friend === 'dodam' ? [2, 3, 2] as const : [0, 1, 2, 3, 2, 1, 0] as const;
    const pace = friend === 'boksoon' || friend === 'deoksu' ? 90 : 72;
    for (const view of views) {
      add(stand, view === 3 ? pace * 4 / 3 : pace);
      const beat = track[track.length - 1];
      beat.pivotView = view;
      // 집에서 정면 인사 중이면 관객을 향한 순간부터 다음 산책까지 옆으로 더 돌지 않는다.
      if (!plan.startsSeated && at === 0 && facing === next) beat.greetingView = 3;
      if (view === 3) facing = next;
    }
  }

  for (const [visit, gestures] of activities[friend].entries()) {
    facing = 1;
    add(dialogueCel, visit === 0 ? 180 : 7100);
    if (plan.startsSeated) lower(true);
    else {
      const departure = friend === 'dodam' ? [3, 2] as const : [3, 2, 1, 0] as const;
      for (const [i, view] of departure.entries()) {
        const firstHalf = i < departure.length / 2;
        add(firstHalf ? front : stand, (firstHalf ? 320 : 360) / departure.length);
        track[track.length - 1].greetingView = view;
      }
    }
    walk(true);
    const sits = friend !== 'deoksu' && (friend !== 'boksil' || visit === 1);
    if (sits) lower(false);
    const begin=track.length;
    const start=time;
    for (const [cel, ms, cue, startValue, endValue] of gestures) add(cel, ms, at, cue, startValue, endValue);
    if(friend==='deoksu' || friend==='dodam') {
      const prop={tile:9+visit,start,end:time};
      for(let i=begin;i<track.length;i++) track[i].prop=prop;
    }

    if (sits) lower(true);
    turnAround(-1);
    add(stand, 120);
    walk(false);
    turnAround(1);
    if (plan.startsSeated) lower(false);
    add(dialogueCel, 320);
  }
  add(dialogueCel, 6500);
  return track;
}

export const routes: Record<FriendId, Beat[]> = {
  boksoon: makeTrack('boksoon'), deoksu: makeTrack('deoksu'), boksil: makeTrack('boksil'),
  hodam: makeTrack('hodam'), dodam: makeTrack('dodam'),
};

// 출발과 정지 때만 속도를 줄인다. 같은 거리 곡선을 몸통과 발의 착지점에 쓴다.
export function boundWalkDistance(time: number): number {
  'worklet';
  const ramp = 0.15;
  const t = Math.min(1, Math.max(0, time));
  if (t < ramp) return (t * t) / (2 * ramp * (1 - ramp));
  if (t > 1 - ramp) return 1 - ((1 - t) ** 2) / (2 * ramp * (1 - ramp));
  return (t - ramp / 2) / (1 - ramp);
}

export function sampleRoute(track: Beat[], elapsed: number, greeting = false) {
  'worklet';
  const time = elapsed % track[track.length - 1].until;
  let lo = 0;
  let hi = track.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (time < track[mid].until) hi = mid;
    else lo = mid + 1;
  }
  const beat = track[lo];
  const pivotView = greeting ? beat.greetingView ?? beat.pivotView : beat.pivotView;
  const start = lo > 0 ? track[lo - 1].until : 0;
  const duration = beat.until - start;
  const t = (time - start) / duration;
  const previous = track[(lo + track.length - 1) % track.length];
  const next = track[(lo + 1) % track.length];
  // 오래 머무는 자세에서는 잠시 쉰 다음 움직인다. 짧은 중간 자세들은 끊지 않고 통과한다.
  const transition = Math.min(duration, 320);
  const blend = Math.max(0, 1 - (beat.until - time) / transition);
  const walkTime = beat.from + (beat.to - beat.from) * t;

  return {
    pivotView,
    handsFreeAtRest: pivotView === undefined && (beat.cel === dialogueCel || beat.cel === stand || beat.cel === seated),
    settling: pivotView !== undefined || beat.walking || (beat.cel>=10 && beat.cel<15) ||
      beat.cue === kneePat ||
      (beat.prop!==undefined && (time-beat.prop.start<950 || beat.prop.end-time<950)),
    item:beat.prop?.tile ?? -1,
    pickupTime:beat.prop ? Math.min(time-beat.prop.start,beat.prop.end-time) : 0,
    cel: beat.cel, nextCel: next.cel, previousCel: previous.cel,
    afterCel: track[(lo + 2) % track.length].cel, blend, beatProgress: t, gait: (beat.cel + t) / 8,
    wasHolding: duration > transition, nextCue: next.cue,
    facing: beat.facing, walking: beat.walking,
    walkTime, progress: beat.boundWalk ? boundWalkDistance(walkTime) : walkTime,
    cue: beat.cue, value: beat.startValue + (beat.endValue - beat.startValue) * t,
  };
}
