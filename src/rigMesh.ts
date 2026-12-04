import { drawProfile } from './profileArtwork';
import type { FriendId } from './conversation';
import { smooth } from './footsteps';
import { rigArtwork, type Region } from './rigArtwork';

export type Point = [number, number];
export type Sprite = {
  tile: number;
  x: number;
  y: number;
  angle: number;
  scale?: number;
  heightScale?: number;
  widthScale?: number;
  fanOpen?: number;
  profile?: { friend: 'boksoon' | 'deoksu' | 'dodam'; headTurn: number };
  fingerBend?: number;
  gripThumb?: 'deoksu' | 'dodam';
  frontSleeve?: {
    elbowX: number; elbowY: number; upperAngle: number; lowerAngle: number;
    cuffX: number; wristTaper: number;
  };
  pawSkin?: { points: Point[]; roll: number; foreleg: boolean };
  limb?: { joint: Point; end: Point; upper: number; lower: number; skinBlendRadius?: number; bendRadius?: number; shoulderAngle?: number; hock?: Point; pastern?: number };
};

// 손 그림 높이에 대한 손목, 손가락 뿌리, 가운데 마디, 끝의 위치와 굽힘 비율.
const fingerJoints: Point[] = [[0, 0], [0.50, 0], [0.73, 0.55], [1, 1]];

// 소품 앞에 보이는 엄지의 윤곽. 주먹 원화 안에서 왼쪽부터 [x, 윗선, 아랫선]을 짚는다.
const gripThumbs: Record<'deoksu' | 'dodam', [number, number, number][]> = {
  deoksu: [[7, 3, 14], [13, 2, 18], [18, 0, 17], [22, 0, 12], [26, 3, 15], [31, 7, 18], [34, 10, 16], [35, 13, 14]],
  dodam: [[11, 9, 19], [15, 5, 21], [20, 3, 21], [23, 4, 17], [27, 6, 18], [30, 10, 16], [31, 12, 14]],
};

// 원화에서 어깨/골반, 팔꿈치/무릎, 발목 관절, 발바닥으로 이어지는 위치.
const puppyForeleg: Point[] = [[37, 22], [34, 59], [43, 100], [39, 124]];
const puppyHindleg: Point[] = [[58, 25], [71, 61], [35, 97], [34, 127]];

// 같은 소매·바지·털 그림이 어깨에서 손목, 골반에서 발목까지 이어진다.
// 관절 근처에서만 굽혀 팔꿈치와 무릎의 양쪽 가장자리가 떨어지지 않게 한다.
export function paintSprites(artwork: Region[], pieces: Sprite[]) {
  'worklet';
  const vertices: { x: number; y: number }[] = [],
    textures: { x: number; y: number }[] = [],
    indices: number[] = [];
  for (const part of pieces) {
    const [u, v, w, h, px, py] = artwork[part.tile];
    if (part.profile) {
      drawProfile({ vertices, textures, indices }, artwork[part.tile], part, part.profile);
      continue;
    }
    const start = vertices.length;
    function row(cx: number, cy: number, nx: number, ny: number, texY: number, innerRadius = Infinity, turn = 0) {
      'worklet';
      const limit = innerRadius === Infinity ? Infinity : innerRadius / Math.max(0.001, Math.hypot(nx, ny));
      const left = turn > 0 ? Math.max(-px, -limit) : -px;
      const right = turn < 0 ? Math.min(w - px, limit) : w - px;
      vertices.push({ x: cx + nx * left, y: cy + ny * left }, { x: cx + nx * right, y: cy + ny * right });
      textures.push({ x: u, y: v + texY }, { x: u + w, y: v + texY });
      const a = vertices.length - 4;
      if (a >= start) indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    if (part.gripThumb) {
      // 손과 소매를 먼저 그리고 종이를 올린 뒤, 같은 손의 엄지만 같은 위치에 다시 그린다.
      const c = 0.5 * Math.cos(part.angle), s = 0.5 * Math.sin(part.angle);
      for (const [x, top, bottom] of gripThumbs[part.gripThumb]) {
        const dx = (x - px) * (part.widthScale ?? 1);
        for (const y of [top, bottom]) {
          const dy = y - py;
          vertices.push({ x: part.x + c * dx - s * dy, y: part.y + s * dx + c * dy });
          textures.push({ x: u + x, y: v + y });
        }
        const a = vertices.length - 4;
        if (a >= start) indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      continue;
    }
    if (part.frontSleeve) {
      // 원래 옷의 어깨선은 몸통에 고정한다. 팔을 들어도 깃과 겨드랑이 위로 소매 끝이 돌출되지 않는다.
      const { elbowX, elbowY, upperAngle, lowerAngle, cuffX, wristTaper } = part.frontSleeve;
      const rows = 32;
      const radius = 12 + 13 * wristTaper;
      const sinL = Math.sin(lowerAngle), cosL = Math.cos(lowerAngle);
      for (let i = 0; i <= rows; i++) {
        const texY = h * i / rows;
        const y = (texY - py) / 2;
        const dy = y - elbowY;
        const t = Math.max(0, Math.min(1, (dy + radius) / (2 * radius)));
        const upper = upperAngle * smooth((y + 2) / (elbowY - radius + 2));
        const sinU = Math.sin(upper), cosU = Math.cos(upper);
        const ex = elbowX * cosU - elbowY * sinU;
        const ey = elbowX * sinU + elbowY * cosU;
        // 팔꿈치를 둥글게 지나는 중심선의 접선에 직물 단면을 놓는다.
        const incoming = Math.min(0, dy + radius) - radius * (1 - t) ** 2;
        const outgoing = Math.max(0, dy - radius) + radius * t ** 2;
        const angle = Math.atan2((1 - t) * sinU + t * sinL, (1 - t) * cosU + t * cosL);
        const cos = Math.cos(angle), sin = Math.sin(angle);
        // 도담이의 맨팔이 돌아가면 손목도 좁아진다. 회전 중심을 소매 끝에 두어 손바닥과 잇는다.
        const wristProgress = smooth((texY / h - 0.72) / 0.26);
        const taper = wristTaper * wristProgress;
        const center = cuffX * taper - elbowX;
        const turn = Math.sin(lowerAngle - upper);
        const tangent = Math.hypot((1 - t)*sinU + t*sinL, (1 - t)*cosU + t*cosL);
        const inside = t > 0 && t < 1 ? 1.85*radius*tangent**3 / Math.max(0.001, Math.abs(turn)) : Infinity;
        row(part.x + ex - incoming * sinU - outgoing * sinL + center * cos,
          part.y + ey + incoming * cosU + outgoing * cosL + center * sin,
          0.5 * (1 - taper) * cos, 0.5 * (1 - taper) * sin, texY, inside, turn);
      }
      continue;
    }
    if (part.pawSkin) {
      const { points, roll, foreleg } = part.pawSkin;
      const bind = foreleg ? puppyForeleg : puppyHindleg;
      // 발가락까지 들어 있는 원화 한 장을 쓴다. 디딘 발은 지면 방향을 유지한다.
      const transforms = bind.map(([x, y], i) => {
        if (i === 3) {
          const c = 0.46 * Math.cos(roll), s = 0.46 * Math.sin(roll);
          return [c, -s, s, c];
        }
        const bx = bind[i + 1][0] - x, by = bind[i + 1][1] - y;
        const dx = points[i + 1][0] - points[i][0], dy = points[i + 1][1] - points[i][1];
        const length = Math.hypot(bx, by);
        const spread = 0.46 * length / Math.max(0.001, Math.hypot(dx, dy));
        const squared = length * length;
        return [(dx * bx + spread * dy * by) / squared, (dx * by - spread * dy * bx) / squared,
          (dy * bx - spread * dx * by) / squared, (dy * by + spread * dx * bx) / squared];
      });
      const rows = 20;
      let bone = 0;
      for (let i = 0; i <= rows; i++) {
        const y = h * i / rows;
        while (bone < 2 && y > bind[bone + 1][1] + 12) bone++;
        const next = bone + 1;
        const phase = Math.min(1, Math.max(0, (y - bind[next][1] + 12) / 24));
        const t = phase * phase * (3 - 2 * phase);
        for (const x of [0, w]) {
          const a = transforms[bone], b = transforms[next];
          const ax = x - bind[bone][0], ay = y - bind[bone][1];
          const bx = x - bind[next][0], by = y - bind[next][1];
          const x0 = points[bone][0] + a[0] * ax + a[1] * ay;
          const y0 = points[bone][1] + a[2] * ax + a[3] * ay;
          vertices.push({ x: x0 + t * (points[next][0] + b[0]*bx+b[1]*by-x0),
            y: y0 + t * (points[next][1]+b[2]*bx+b[3]*by-y0) });
          textures.push({ x: u + x, y: v + y });
        }
        const last = vertices.length - 4;
        if (i > 0) indices.push(last,last+1,last+2,last+1,last+3,last+2);
      }
      continue;
    }
    if (part.fanOpen !== undefined) {
      // 부채살마다 같은 손잡이 둘레로 접힌다. 펼쳐질 때 부채의 길이는 일정하다.
      const columns = 9,
        rows = 4,
        opening = part.fanOpen;
      for (let j = 0; j <= rows; j++)
        for (let i = 0; i <= columns; i++) {
          const tx = (w * i) / columns,
            ty = (h * j) / rows;
          const dx = (tx - px) * 0.5,
            dy = (ty - py) * 0.5;
          const theta = Math.atan2(dx, -dy) * opening + part.angle,
            radius = Math.hypot(dx, dy);
          vertices.push({ x: part.x + radius * Math.sin(theta), y: part.y - radius * Math.cos(theta) });
          textures.push({ x: u + tx, y: v + ty });
          if (i > 0 && j > 0) {
            const d = vertices.length - 1,
              c = d - 1,
              b = d - columns - 1,
              a = b - 1;
            indices.push(a, b, c, b, d, c);
          }
        }
      continue;
    }
    if (part.fingerBend !== undefined) {
      // 손목과 손바닥은 소매를 따라가고, 손가락 마디에서만 가볍게 굽힌다.
      const halfWidth = (part.widthScale ?? 0.78) * 0.5;
      let y = 0;
      let x = part.x + 0.5 * py * Math.sin(part.angle);
      let centerY = part.y - 0.5 * py * Math.cos(part.angle);
      let angle = part.angle;
      for (const [height, bend] of fingerJoints) {
        const endY = height * h;
        const next = part.angle + part.fingerBend * bend;
        const direction = (angle + next) / 2;
        const length = (endY - y) * 0.5;
        x -= length * Math.sin(direction);
        centerY += length * Math.cos(direction);
        // 옆에서 보는 손바닥의 폭을 줄이고, 손목과 소매의 중심은 일치시킨다.
        row(x, centerY, halfWidth * Math.cos(next), halfWidth * Math.sin(next), endY);
        y = endY;
        angle = next;
      }
      continue;
    }
    if (!part.limb) {
      const z = (part.scale ?? 1) * 0.5,
        c = z * Math.cos(part.angle),
        s = z * Math.sin(part.angle);
      const depth = part.heightScale ?? 1;
      const width = part.widthScale ?? 1;
      row(part.x + s * py * depth, part.y - c * py * depth, c * width, s * width, 0);
      row(part.x - s * (h - py) * depth, part.y + c * (h - py) * depth, c * width, s * width, h);
      continue;
    }
    const { joint, end, upper, lower, hock, pastern, skinBlendRadius } = part.limb;
    if (skinBlendRadius) {
      // 호담이의 줄무늬는 무릎 양쪽 뼈를 따라 함께 휜다. 깊이 접어도 무늬 중심은 관절에 남긴다.
      const ax = (joint[0] - part.x) / upper, ay = (joint[1] - part.y) / upper;
      const bx = (end[0] - joint[0]) / lower, by = (end[1] - joint[1]) / lower;
      const lengthA = Math.max(0.001, Math.hypot(ax, ay)), lengthB = Math.max(0.001, Math.hypot(bx, by));
      const halfWidth = (part.widthScale ?? 1) * 0.5;
      function stripeRow(depth: number, t: number) {
        'worklet';
        const fromJoint = depth - upper, before = 1 - t;
        row(joint[0] + fromJoint * (before * ax + t * bx), joint[1] + fromJoint * (before * ay + t * by),
          halfWidth * (before * ay / lengthA + t * by / lengthB), -halfWidth * (before * ax / lengthA + t * bx / lengthB),
          py + 2 * depth);
      }
      stripeRow(-py / 2, 0);
      for (let i = 0; i <= 12; i++) {
        const t = i / 12;
        stripeRow(upper + (2 * t - 1) * skinBlendRadius, smooth(t));
      }
      stripeRow((h - py) / 2, 1);
      continue;
    }
    const anchors: Point[] = [[part.x, part.y], joint];
    const lengths = [upper, lower];
    if (hock && pastern) {
      anchors.push(hock);
      lengths.push(pastern);
    }
    anchors.push(end);

    // 한 줄의 털·소매 그림을 관절 앞뒤에서만 부드럽게 굽힌다.
    // 그림 속 뼈 길이를 기준으로 피부를 배분해 먼팔의 원근 단축도 유지한다.
    function skinRow(x: number, y: number, dx: number, dy: number, depth: number, radius = Infinity, turn = 0) {
      'worklet';
      const norm = Math.max(0.001, Math.hypot(dx, dy));
      const halfWidth = (part.widthScale ?? 1) * 0.5;
      row(x, y, halfWidth * dy / norm, -halfWidth * dx / norm, Math.max(0, Math.min(h, py + 2 * depth)), radius, turn);
    }
    let depth = 0;
    for (let i = 0; i < lengths.length; i++) {
      const a = anchors[i], b = anchors[i + 1];
      const dx = (b[0] - a[0]) / lengths[i], dy = (b[1] - a[1]) / lengths[i];
      if (i === 0) {
        const top = -py / 2;
        const anchor = part.limb.shoulderAngle;
        const sx = anchor === undefined ? dx : -Math.sin(anchor);
        const sy = anchor === undefined ? dy : Math.cos(anchor);
        skinRow(a[0] + sx * top, a[1] + sy * top, sx, sy, top);
        skinRow(a[0], a[1], sx, sy, 0);
        if (anchor !== undefined) {
          const cap = Math.min(13, lengths[i] * 0.4);
          skinRow(a[0] + dx*cap, a[1] + dy*cap, dx, dy, cap);
        }
      } else {
        const prev = anchors[i - 1];
        const ux = (a[0] - prev[0]) / lengths[i - 1], uy = (a[1] - prev[1]) / lengths[i - 1];
        const shortest = Math.min(lengths[i - 1], lengths[i]);
        const radius = part.limb.bendRadius ?? (hock ? Math.min(12, shortest * 0.46) : Math.min(10, shortest * 0.22));
        const slices = part.limb.bendRadius ? 10 : 4;
        for (let j = 0; j <= slices; j++) {
          const t = j / slices;
          const x = a[0] - ux * radius * (1 - t) ** 2 + dx * radius * t * t;
          const y = a[1] - uy * radius * (1 - t) ** 2 + dy * radius * t * t;
          const tx = ux + (dx - ux) * t, ty = uy + (dy - uy) * t;
          const turn = ux*dy - uy*dx;
          // 굽힌 관절 안쪽의 천이 곡률 중심을 넘으면 삼각형이 뒤집혀 선이 튀어나온다.
          const inner = 1.85 * radius * Math.hypot(tx, ty)**3 / Math.max(0.001, Math.abs(turn));
          skinRow(x, y, tx, ty, depth + (2*t - 1)*radius, inner, turn);
        }
      }
      depth += lengths[i];
      if (i === lengths.length - 1) {
        const bottom = (h - py) / 2;
        skinRow(b[0] + dx * (bottom - depth), b[1] + dy * (bottom - depth), dx, dy, bottom);
      }
    }
  }
  return { vertices, textures, indices };
}

export function paintRig(friend: FriendId, pieces: Sprite[]) {
  'worklet';
  return paintSprites(rigArtwork[friend], pieces);
}
