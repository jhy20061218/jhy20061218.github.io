// 地图：64×64 的竞技场，全部由轴对齐方块组成（便于碰撞和射线检测）
// box = { min:[x,y,z], max:[x,y,z], kind }

export const ARENA = 32; // 半边长
export const WALL_H = 6;

const boxes = [];

function b(cx, cz, w, d, h, y0 = 0, kind = 'crate') {
  boxes.push({
    min: [cx - w / 2, y0, cz - d / 2],
    max: [cx + w / 2, y0 + h, cz + d / 2],
    kind,
  });
}

// 外围墙
b(0, -ARENA - 0.5, ARENA * 2 + 2, 1, WALL_H, 0, 'wall');
b(0, ARENA + 0.5, ARENA * 2 + 2, 1, WALL_H, 0, 'wall');
b(-ARENA - 0.5, 0, 1, ARENA * 2, WALL_H, 0, 'wall');
b(ARENA + 0.5, 0, 1, ARENA * 2, WALL_H, 0, 'wall');

// 中央高台 + 四个台阶箱
b(0, 0, 8, 8, 2, 0, 'platform');
b(5, 0, 2, 2, 1);
b(-5, 0, 2, 2, 1);
b(0, 5, 2, 2, 1);
b(0, -5, 2, 2, 1);
b(1.5, 1.5, 1.5, 1.5, 1.1, 2); // 台上掩体
b(-1.5, -1.5, 1.5, 1.5, 1.1, 2);

// 四个象限的 L 形掩体墙
for (const sx of [1, -1]) {
  for (const sz of [1, -1]) {
    b(14 * sx, 10 * sz, 1, 8, 3, 0, 'cover');
    b(10 * sx, 14 * sz, 8, 1, 3, 0, 'cover');
  }
}

// 矮墙
b(0, 16, 10, 1, 1.2, 0, 'cover');
b(0, -16, 10, 1, 1.2, 0, 'cover');
b(17, 0, 1, 10, 1.2, 0, 'cover');
b(-17, 0, 1, 10, 1.2, 0, 'cover');

// 柱子
for (const s of [1, -1]) {
  b(8 * s, 22, 2, 2, 4, 0, 'pillar');
  b(8 * s, -22, 2, 2, 4, 0, 'pillar');
  b(22, 8 * s, 2, 2, 4, 0, 'pillar');
  b(-22, 8 * s, 2, 2, 4, 0, 'pillar');
}

// 散落的木箱（可以跳上去）
b(21, -4, 2, 2, 2); b(23, -4, 2, 2, 1);
b(-21, 4, 2, 2, 2); b(-23, 4, 2, 2, 1);
b(4, 21, 2, 2, 2); b(4, 23, 2, 2, 1);
b(-4, -21, 2, 2, 2); b(-4, -23, 2, 2, 1);
b(10, -6, 1.5, 1.5, 1.5); b(-10, 6, 1.5, 1.5, 1.5);
b(6, 10, 1.5, 1.5, 1.5); b(-6, -10, 1.5, 1.5, 1.5);
b(26, 14, 3, 1.5, 1.2); b(-26, -14, 3, 1.5, 1.2);
b(14, -26, 1.5, 3, 1.2); b(-14, 26, 1.5, 3, 1.2);

export const BOXES = boxes;

// 与 game-server/src/index.js 中的 SPAWNS 保持一致：[x, z, yaw]
export const SPAWNS = [
  [26, 26, Math.PI * 0.25], [-26, 26, -Math.PI * 0.25],
  [26, -26, Math.PI * 0.75], [-26, -26, -Math.PI * 0.75],
  [0, 27, 0], [0, -27, Math.PI], [27, 0, Math.PI * 0.5], [-27, 0, -Math.PI * 0.5],
];

// 射线与 AABB 求交（slab 法），返回距离或 null
export function rayBox(o, d, min, max, maxDist = Infinity) {
  let tmin = 0;
  let tmax = maxDist;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < min[i] || o[i] > max[i]) return null;
    } else {
      const inv = 1 / d[i];
      let t1 = (min[i] - o[i]) * inv;
      let t2 = (max[i] - o[i]) * inv;
      if (t1 > t2) [t1, t2] = [t2, t1];
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return null;
    }
  }
  return tmin;
}

// 射线与地图的最近交点距离（含地面 y=0）
export function rayMap(o, d, maxDist) {
  let best = maxDist;
  for (const bx of boxes) {
    const t = rayBox(o, d, bx.min, bx.max, best);
    if (t !== null && t < best) best = t;
  }
  if (d[1] < 0) {
    const t = -o[1] / d[1];
    if (t >= 0 && t < best) best = t;
  }
  return best;
}
