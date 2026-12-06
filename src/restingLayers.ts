import type { FriendId } from './conversation';

// 조각의 배치 좌표(x, y, 너비, 높이)와 그림판에서 조각이 시작되는 행.
export type Tile = readonly [x: number, y: number, width: number, height: number, row: number];
type Joint = { tile: Tile; pivot: readonly [number, number]; front: boolean; direction: number };
type Artwork = {
  source: number; height: number; mouth: Tile; joints: Joint[];
  // 이 두 높이 사이의 옷감·가슴만 호흡을 흡수한다. 그 아래 발과 의자는 고정된다.
  chest: readonly [number, number]; lift: number; breathPeriod: number;
};

export const layers: Record<FriendId, Artwork> = {
  boksil: {
    source: require('../assets/friends/motion/boksil.webp'), height: 481,
    mouth: [148, 108, 50, 39, 440], chest: [173, 244], lift: 2.4, breathPeriod: 3.9,
    joints: [{ tile: [9, 146, 93, 110, 326], pivot: [67, 243], front: false, direction: 1 }],
  },
  hodam: {
    source: require('../assets/friends/motion/hodam.webp'), height: 514,
    mouth: [129, 100, 67, 30, 482], chest: [150, 225], lift: 2.3, breathPeriod: 5.1,
    joints: [{ tile: [7, 111, 83, 162, 316], pivot: [66, 257], front: false, direction: 1 }],
  },
  dodam: {
    source: require('../assets/friends/motion/dodam.webp'), height: 345,
    mouth: [104, 111, 50, 33, 310], chest: [158, 208], lift: 1.7, breathPeriod: 4.6, joints: [],
  },
  boksoon: {
    source: require('../assets/friends/motion/boksoon.webp'), height: 665,
    mouth: [135, 148, 49, 22, 641], chest: [207, 303], lift: 2.5, breathPeriod: 5.5,
    joints: [{ tile: [87, 308, 158, 80, 557], pivot: [103, 326], front: true, direction: -1 }],
  },
  deoksu: {
    source: require('../assets/friends/motion/deoksu.webp'), height: 1077,
    mouth: [97, 130, 50, 21, 1054], chest: [227, 330], lift: 2.8, breathPeriod: 5.2,
    joints: [
      { tile: [16, 172, 57, 230, 586], pivot: [62, 193], front: true, direction: 1 },
      { tile: [161, 172, 57, 230, 820], pivot: [172, 193], front: true, direction: -1 },
    ],
  },
};
