// 地图：64×64 的竞技场，全部由轴对齐方块组成（便于碰撞和射线检测）
// box = { min:[x,y,z], max:[x,y,z], kind }

export const ARENA = 32; // 半边长
export const WALL_H = 6;

const boxes = [];

function b(cx, cz, w, d, h, y0 = 0, kind = 'crate', extra = null) {
  boxes.push({
    min: [cx - w / 2, y0, cz - d / 2],
    max: [cx + w / 2, y0 + h, cz + d / 2],
    kind,
    ...extra,
  });
}
// 标准 20 尺集装箱：6.06 × 2.44 × 2.59 米
const CL = 6.06, CW = 2.44, CH = 2.59;
// alongX：长度方向沿 X；color：油漆颜色序号
function container(cx, cz, alongX, color, y0 = 0, flip = false) {
  b(cx, cz, alongX ? CL : CW, alongX ? CW : CL, CH, y0, 'container', { color, flip });
}
// 油桶：直径 0.58 米，高 0.88 米（碰撞用 0.6 的方块）
function barrels(list) {
  for (const [x, z, color, y0 = 0] of list) b(x, z, 0.6, 0.6, 0.88, y0, 'barrel', { color });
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

// 四个象限：两个集装箱摆成 L 形（原来的 L 形掩体墙），其中两处再叠一层
let ci = 0;
for (const sx of [1, -1]) {
  for (const sz of [1, -1]) {
    container(14 * sx, 10 * sz, false, ci++, 0, sx < 0);
    container(9.6 * sx, 14 * sz, true, ci++, 0, sz < 0);
  }
}
container(14, 10, false, 3, CH, true);
container(-14, -10, false, 0, CH);

// 沿外墙的集装箱（两层）
container(-14, -ARENA + CW / 2 + 0.1, true, 1);
container(-14.4, -ARENA + CW / 2 + 0.1, true, 4, CH, true);
container(14, ARENA - CW / 2 - 0.1, true, 2, 0, true);
container(ARENA - CW / 2 - 0.1, -15, false, 5);
container(-ARENA + CW / 2 + 0.1, 15, false, 0, 0, true);
container(-ARENA + CW / 2 + 0.1, 15.4, false, 2, CH);

// 矮墙：混凝土防撞墩（新泽西护栏）
b(0, 16, 10, 0.62, 1.05, 0, 'barrier');
b(0, -16, 10, 0.62, 1.05, 0, 'barrier');
b(17, 0, 0.62, 10, 1.05, 0, 'barrier');
b(-17, 0, 0.62, 10, 1.05, 0, 'barrier');

// 油桶堆
barrels([
  [18.5, -18.5, 0], [19.15, -18.4, 0], [18.8, -17.75, 1],
  [-18.5, 18.5, 2], [-19.15, 18.4, 0], [-18.8, 17.75, 2],
  [16, 8.6, 1], [16.1, 9.25, 1],
  [-16, -8.6, 3], [-16.1, -9.25, 0],
  [-10.4, -31.2, 4], [-9.75, -31.2, 0], [-10.1, -30.6, 4],
  [10.4, 31.2, 2], [9.75, 31.1, 1],
  [31.2, -11.4, 0], [31.2, -10.75, 3],
  [3.2, -3.2, 1, 2], [-3.2, 3.2, 2, 2], // 高台上
]);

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

// 外墙内侧每 8 米一根混凝土壁柱（让大墙面有节奏，不再是一整块平板）；和别的东西重叠的位置跳过
{
  const hit = (x0, z0, x1, z1) => boxes.some((o) => o.kind !== 'wall' && o.min[1] < 1 && x0 < o.max[0] && o.min[0] < x1 && z0 < o.max[2] && o.min[2] < z1);
  const T = 0.35, W = 0.7;
  for (let k = -28; k <= 28; k += 8) {
    for (const s of [1, -1]) {
      const e = s * (ARENA - T / 2);
      if (!hit(k - W / 2, e - T / 2, k + W / 2, e + T / 2)) b(k, e, W, T, WALL_H, 0, 'wall');
      if (!hit(e - T / 2, k - W / 2, e + T / 2, k + W / 2)) b(e, k, T, W, WALL_H, 0, 'wall');
    }
  }
}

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
