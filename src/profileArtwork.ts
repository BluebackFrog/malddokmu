import type { FriendId } from './conversation';
import { smooth } from './footsteps';
import { rigArtwork, type Region } from './rigArtwork';
import type { Point, Sprite } from './rigMesh';

type Profile = 'boksoon' | 'deoksu' | 'dodam';
type Mesh = { vertices: { x: number; y: number }[]; textures: { x: number; y: number }[]; indices: number[] };
type Row = [y: number, left: number, right: number, flank?: number];
export type Eye = { center: Point; rx: number; ry: number; tilt: number; skin: Point };

// 옆모습 원화의 머리·목·옷깃은 한 장으로 둔다. 소매와 바지에 가려진 옆선만 잘라낸다.
const profiles: Record<Profile, {
  waist: Point; neck: Point; width: number; height: number; rows: Row[]; hem: number[];
  eyes: Eye[];
}> = {
  boksoon: {
    waist: [84, 294], neck: [91, 150], width: 0.46, height: 0.49,
    rows: [[0, 0, 163], [122, 0, 163], [146, 0, 163], [160, 55, 119], [169, 46, 124], [178, 61, 147, 44], [189, 74, 144, 40], [203, 81, 143, 38],
    [226, 75, 142, 36], [247, 66, 141, 33], [272, 68, 142, 30], [297, 72, 141, 27], [315, 72, 141, 26]],
    hem: [303, 308, 311, 314, 315, 312, 310, 311, 307],
    eyes: [{ center: [99, 87], rx: 10, ry: 5, tilt: -.35, skin: [98, 80] }, { center: [130, 76], rx: 8, ry: 5, tilt: -.38, skin: [129, 68] }],
  },
  deoksu: {
    waist: [76, 300], neck: [81, 150], width: 0.46, height: 0.48,
    rows: [[0, 0, 163], [122, 0, 163], [147, 0, 163], [160, 44, 114], [168, 36, 119], [181, 42, 129, 30], [194, 61, 138, 25], [207, 70, 135, 21],
    [225, 68, 133, 18], [251, 59, 132, 20], [273, 55, 132, 16], [307, 62, 130, 16], [326, 62, 130, 19]],
    hem: [315, 317, 320, 322, 322, 321, 317, 319, 318],
    eyes: [{ center: [106, 84], rx: 7.5, ry: 4.8, tilt: -.12, skin: [106, 78] }, { center: [140, 82], rx: 5.5, ry: 4.5, tilt: -.12, skin: [140, 76] }],
  },
  dodam: {
    waist: [96, 251], neck: [99, 160], width: 0.41, height: 0.52,
    rows: [[0, 0, 180], [132, 0, 180], [147, 0, 180], [158, 73, 125], [168, 55, 135], [175, 62, 142, 53], [190, 72, 138, 45], [205, 73, 140, 42],
    [224, 73, 141, 41], [243, 67, 144, 40], [254, 61, 146, 38], [272, 58, 148, 38]],
    hem: [255, 258, 261, 265, 266, 258, 267, 266, 260],
    eyes: [{ center: [91, 107], rx: 14, ry: 9, tilt: -.07, skin: [86, 94] }, { center: [137, 102], rx: 10, ry: 10, tilt: -.16, skin: [134, 90] }],
  },
};
const puppyEyes: Eye[] = [
  { center: [99.6, 97.2], rx: 16.0, ry: 15.1, tilt: -.29, skin: [95, 80] },
  { center: [131, 81.7], rx: 9.8, ry: 13.3, tilt: -.39, skin: [121, 76] },
];

const tigerEyes: Eye[] = [
  { center: [85.5, 81], rx: 17.1, ry: 17.2, tilt: -0.12, skin: [86, 62] },
  { center: [129, 80], rx: 10.0, ry: 15.8, tilt: -0.10, skin: [125, 62] },
];

export function eyeUniforms(friend: FriendId) {
  const animal = friend === 'boksil' || friend === 'hodam';
  let eyes: Eye[];
  if (friend === 'boksil') eyes = puppyEyes;
  else if (friend === 'hodam') eyes = tigerEyes;
  else eyes = profiles[friend].eyes;
  const tile = animal ? 0 : profileTile(friend);
  return atlasEyeUniforms(rigArtwork[friend][tile], eyes);
}

export function atlasEyeUniforms([u, v]: Region, eyes: Eye[]) {
  function eye({ center, rx, ry, tilt, skin }: Eye) {
    return {
      shape: [u + center[0], v + center[1], rx, ry],
      paint: [u + skin[0], v + skin[1], Math.cos(tilt), Math.sin(tilt)],
    };
  }
  const left = eye(eyes[0]);
  const right = eye(eyes[1]);
  return { eyeA: left.shape, paintA: left.paint, eyeB: right.shape, paintB: right.paint };
}

export function profileTile(friend: Profile) {
  'worklet';
  return friend === 'dodam' ? 37 : 35;
}

export function drawProfile(mesh: Mesh, region: Region, part: Sprite, pose: NonNullable<Sprite['profile']>) {
  'worklet';
  const art = profiles[pose.friend];
  const [u, v] = region;
  const c = Math.cos(part.angle), s = Math.sin(part.angle);
  function map(x: number, y: number): Point {
    'worklet';
    const head = smooth((art.neck[1] + 4 - y) / 24);
    const a = pose.headTurn * head, ca = Math.cos(a), sa = Math.sin(a);
    // 귀가 어깨 위에 머물도록 도담이의 턱과 얼굴 중심을 옷깃 쪽으로 당긴다.
    const dx = (x - art.neck[0]) * art.width, dy = (y - art.neck[1]) * art.height;
    const localX = (art.neck[0] - art.waist[0]) * art.width + dx * ca - dy * sa - (pose.friend === 'dodam' ? 4.3 * head : 0);
    const localY = (art.neck[1] - art.waist[1]) * art.height + dx * sa + dy * ca + (pose.friend === 'dodam' ? 2 * head : 0);
    return [part.x + c * localX - s * localY, part.y + s * localX + c * localY];
  }
  const rows = art.rows;
  const start = mesh.vertices.length, columns = 8;
  for (let j = 0; j < rows.length; j++) {
    const [y, left, right, flank = left] = rows[j];
    for (let i = 0; i <= columns; i++) {
      // 소매 뒤에 가려진 옆구리는 바로 옆의 옷감으로 이어서, 팔이 벌어져도 열린 단면이 없다.
      const x = i === 0 ? flank : left + (right - left) * (i - 1) / (columns - 1);
      const tx = i === 0 ? left + Math.min(16, (left - flank) * 0.68) : x;
      const sy = j === rows.length - 1 ? art.hem[i] : y;
      const [vx, vy] = map(x, sy);
      mesh.vertices.push({ x: vx, y: vy });
      mesh.textures.push({ x: u + tx, y: v + sy });
      if (i && j && !(pose.friend === 'deoksu' && i === 1)) {
        const d = start + j * (columns + 1) + i;
        const a = d - columns - 2, b = a + 1;
        mesh.indices.push(a, b, d - 1, b, d, d - 1);
      }
    }
  }
  if (pose.friend === 'deoksu') {
    // 신문을 볼 때 드러나는 재킷 등판은 소매와 주머니가 없는 옆선 원화에서 가져온다.
    const [backU, backV] = rigArtwork.deoksu[1];
    const strip = mesh.vertices.length;
    for (let j = 0; j < rows.length; j++) {
      const [y, left, , flank = left] = rows[j];
      const sourceY = Math.max(50, Math.min(156, y - 163));
      const edge = 24 - (sourceY - 50) * 0.057;
      for (let i = 0; i < 2; i++) {
        const sy = j === rows.length - 1 ? art.hem[i] : y;
        const [vx, vy] = map(i === 0 ? flank : left, sy);
        mesh.vertices.push({ x: vx, y: vy });
        mesh.textures.push({ x: backU + edge + (i === 0 ? 0 : left - flank), y: backV + sourceY });
      }
      if (j > 0) {
        const a = strip + 2 * (j - 1);
        mesh.indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
  }
}
