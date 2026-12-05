// 地图上的写实道具：集装箱、油桶、混凝土防撞墩（新泽西护栏）。
// 碰撞还是用 map.js 里的轴对齐方块，这里只负责好看的模型；每个道具按材质合并成少量网格，绘制调用不多。
import * as THREE from './vendor/three.module.min.js';
import { mergeGeometries } from './vendor/BufferGeometryUtils.js';

// ---------- 程序贴图：油漆上的污渍、雨水流痕、锈斑 ----------
function canvas(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
const rnd = (a, b) => a + Math.random() * (b - a);
// 白底的“脏污”贴图，乘在油漆颜色上
const grime = canvas(512, 512, (g, w, h) => {
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, h);
  // 从上往下的雨水流痕
  for (let i = 0; i < 140; i++) {
    const x = rnd(0, w), len = rnd(40, 300), y = rnd(-40, h * 0.6);
    const gr = g.createLinearGradient(0, y, 0, y + len);
    const a = rnd(0.05, 0.16);
    gr.addColorStop(0, `rgba(60,45,30,${a})`);
    gr.addColorStop(1, 'rgba(60,45,30,0)');
    g.fillStyle = gr;
    g.fillRect(x, y, rnd(2, 7), len);
  }
  // 锈斑和磕碰
  for (let i = 0; i < 30; i++) {
    const x = rnd(0, w), y = rnd(h * 0.3, h), r = rnd(1.5, 9);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(110,55,25,${rnd(0.15, 0.4)})`);
    gr.addColorStop(1, 'rgba(110,55,25,0)');
    g.fillStyle = gr;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  // 底部一圈泥土
  const gr = g.createLinearGradient(0, h, 0, h * 0.8);
  gr.addColorStop(0, 'rgba(70,58,44,0.55)');
  gr.addColorStop(1, 'rgba(70,58,44,0)');
  g.fillStyle = gr;
  g.fillRect(0, h * 0.8, w, h * 0.2);
  // 细颗粒
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = `rgba(0,0,0,${rnd(0.02, 0.07)})`;
    g.fillRect(rnd(0, w), rnd(0, h), 1.5, 1.5);
  }
});

// 集装箱侧面的箱号和标识（虚构的编号）
function containerLabel(code) {
  return canvas(512, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(240,240,235,0.92)';
    g.font = 'bold 62px Arial, sans-serif';
    g.fillText(code, 10, 70);
    g.font = 'bold 30px Arial, sans-serif';
    g.fillText('45G1', 10, 118);
    g.font = '22px Arial, sans-serif';
    g.fillText('MAX GROSS  30.480 KG', 10, 180);
    g.fillText('TARE          3.750 KG', 10, 210);
    g.fillText('CU.CAP.     67.7 CU.M', 10, 240);
  });
}

const PAINTS = [0x8b3a2b, 0x2a527a, 0x3d5b3a, 0xb06a2a, 0x6b6e70, 0x7a2626];
const paintMats = new Map();
function paint(color) {
  if (!paintMats.has(color)) {
    paintMats.set(color, new THREE.MeshStandardMaterial({ color, map: grime, roughness: 0.62, metalness: 0.35, envMapIntensity: 0.6 }));
  }
  return paintMats.get(color);
}
const steelDark = new THREE.MeshStandardMaterial({ color: 0x3a3936, map: grime, roughness: 0.55, metalness: 0.6 });
const zinc = new THREE.MeshStandardMaterial({ color: 0x9a9890, roughness: 0.4, metalness: 0.85 });

// 把一组几何体（已经各自变换好）合并成一个网格
function merged(parts, mat) {
  const geos = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of geos) for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  const m = new THREE.Mesh(mergeGeometries(geos), mat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
const boxG = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

// 瓦楞板：沿 x 方向的梯形波纹，厚度方向是 +z（朝外），沿 y 拉伸 height。
// 板中心在原点，外表面最外处 z = 0
function corrugated(len, height, pitch = 0.278, depth = 0.036) {
  const n = Math.max(1, Math.round(len / pitch));
  const p = len / n;
  const s = new THREE.Shape();
  const x0 = -len / 2;
  s.moveTo(x0, -0.05);
  for (let i = 0; i < n; i++) {
    const a = x0 + i * p;
    s.lineTo(a, -depth);
    s.lineTo(a + p * 0.12, 0);
    s.lineTo(a + p * 0.38, 0);
    s.lineTo(a + p * 0.5, -depth);
    s.lineTo(a + p, -depth);
  }
  s.lineTo(len / 2, -0.05);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: height, bevelEnabled: false, curveSegments: 1 });
  // 形状里的 y（≤0，往里）-> z；拉伸方向 z -> -y，再整体抬高 height。外表面朝 +z
  g.rotateX(Math.PI / 2);
  g.translate(0, height, 0);
  // 侧面 UV 按米铺，配合脏污贴图（2.4 米一张）
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 2.4, pos.getY(i) / 2.6);
  return g;
}

let labelN = 0;
// 集装箱：长度方向沿局部 X。L 长、W 宽、H 高，底面在 y=0
function container(L, W, H, color) {
  const g = new THREE.Group();
  const P = [];
  const F = [];
  const rail = 0.16, post = 0.17;
  const ph = H - rail * 2;
  // 两个长侧面
  for (const s of [1, -1]) {
    const c = corrugated(L - post * 2, ph);
    if (s < 0) c.rotateY(Math.PI);
    c.translate(0, rail, s * (W / 2 - 0.02));
    P.push(c);
  }
  // 封闭端（竖向瓦楞）
  const e = corrugated(W - post * 2, ph, 0.25, 0.03);
  e.rotateY(-Math.PI / 2).translate(-(L / 2 - 0.02), rail, 0);
  P.push(e);
  // 门端：两扇门，竖向的浅压筋 + 四根锁杆
  for (const s of [1, -1]) {
    const d = corrugated(W / 2 - post - 0.01, ph, 0.33, 0.018);
    d.rotateY(Math.PI / 2).translate(L / 2 - 0.03, rail, s * (W / 4 - post / 2 + 0.005));
    P.push(d);
  }
  // 顶板（略低于顶梁）
  P.push(boxG(L - 0.1, 0.04, W - 0.1, 0, H - 0.05, 0));
  // 框架：四根角柱，上下纵梁、端梁
  for (const sx of [1, -1]) for (const sz of [1, -1]) F.push(boxG(post, H, post, sx * (L / 2 - post / 2), H / 2, sz * (W / 2 - post / 2)));
  for (const y of [rail / 2, H - rail / 2]) {
    for (const sz of [1, -1]) F.push(boxG(L, rail, 0.12, 0, y, sz * (W / 2 - 0.06)));
    for (const sx of [1, -1]) F.push(boxG(0.12, rail, W, sx * (L / 2 - 0.06), y, 0));
  }
  // 角件（灰色的铸钢块）
  const Z = [];
  for (const sx of [1, -1]) for (const sz of [1, -1]) for (const y of [0.06, H - 0.06]) Z.push(boxG(0.18, 0.12, 0.18, sx * (L / 2 - 0.09), y, sz * (W / 2 - 0.09)));
  // 门锁杆和把手
  for (const z of [-0.85, -0.35, 0.35, 0.85].map((k) => k * W / 2)) {
    Z.push(new THREE.CylinderGeometry(0.018, 0.018, H - 0.25, 8).translate(L / 2 + 0.012, H / 2, z));
    Z.push(boxG(0.03, 0.04, 0.22, L / 2 + 0.03, 1.05, z + 0.08));
    for (const y of [0.35, H - 0.35]) Z.push(boxG(0.05, 0.08, 0.06, L / 2 + 0.01, y, z));
  }
  g.add(merged(P, paint(color)), merged(F, paint(color)), merged(Z, steelDark));
  // 箱号贴在两个长侧面靠门的一端
  const code = `${['TGHU', 'MSKU', 'CMAU', 'HLXU', 'SEGU'][labelN % 5]} ${String(100000 + ((labelN * 7919) % 899999)).slice(0, 6)} ${labelN % 10}`;
  labelN++;
  const lm = new THREE.MeshStandardMaterial({ map: containerLabel(code), transparent: true, roughness: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  for (const s of [1, -1]) {
    const q = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.7), lm);
    q.position.set(s * (L / 2 - 1.05), H - 0.65, s * (W / 2 + 0.003));
    if (s < 0) q.rotation.y = Math.PI;
    g.add(q);
  }
  return g;
}

// 油桶（200 升钢桶）：旋转体轮廓，两道滚箍，上下卷边，桶盖上两个注油口
const BARREL_PAINTS = [0x1d4f8c, 0x8c2a1f, 0xb8902a, 0x3e5a3a, 0x2b2b2d];
let barrelGeo = null;
function barrelGeometry() {
  if (barrelGeo) return barrelGeo;
  const R = 0.286, H = 0.88;
  const pts = [[0, 0.004], [R - 0.012, 0.004], [R - 0.004, 0.012], [R + 0.004, 0.02], [R, 0.03]];
  for (const y of [H / 3, H * 2 / 3]) pts.push([R, y - 0.025], [R + 0.012, y - 0.01], [R + 0.012, y + 0.01], [R, y + 0.025]);
  pts.push([R, H - 0.03], [R + 0.004, H - 0.02], [R - 0.004, H - 0.006], [R - 0.016, H - 0.004], [R - 0.016, H - 0.016], [0, H - 0.016]);
  const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 40);
  const uv = g.attributes.uv, pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) uv.setY(i, pos.getY(i) / 1.0);
  barrelGeo = g;
  return g;
}
function barrel(color, tilt) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(barrelGeometry(), paint(color));
  body.castShadow = body.receiveShadow = true;
  g.add(body);
  for (const [x, z, r] of [[0.17, 0.04, 0.03], [-0.15, -0.06, 0.02]]) {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.018, 12), zinc);
    cap.position.set(x, 0.872, z);
    g.add(cap);
  }
  g.rotation.y = tilt;
  return g;
}

// 新泽西护栏：混凝土，下宽上窄。沿局部 X，长 len，每 2.5 米一节
function barrier(len, W, H, mat) {
  const s = new THREE.Shape();
  const hw = W / 2;
  const pts = [[-hw, 0], [hw, 0], [hw, 0.075], [hw * 0.62, H * 0.32], [hw * 0.3, H], [-hw * 0.3, H], [-hw * 0.62, H * 0.32], [-hw, 0.075]];
  s.moveTo(...pts[0]);
  for (const p of pts.slice(1)) s.lineTo(...p);
  s.closePath();
  const n = Math.max(1, Math.round(len / 2.5));
  const seg = len / n;
  const parts = [];
  for (let i = 0; i < n; i++) {
    const g = new THREE.ExtrudeGeometry(s, { depth: seg - 0.04, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.012, bevelSegments: 1 });
    g.rotateY(Math.PI / 2).translate(-len / 2 + i * seg + 0.02, 0, 0);
    const pos = g.attributes.position, uv = g.attributes.uv, nor = g.attributes.normal;
    for (let k = 0; k < pos.count; k++) {
      // UV 按米 / 2（和地图方块一致）
      const ax = Math.abs(nor.getX(k));
      uv.setXY(k, ax > 0.7 ? pos.getZ(k) / 2 : pos.getX(k) / 2, pos.getY(k) / 2);
    }
    parts.push(g);
  }
  return merged(parts, mat);
}

// bx 来自 map.js：{ min, max, kind, color? }
export function buildProp(bx, { concrete }) {
  const w = bx.max[0] - bx.min[0], h = bx.max[1] - bx.min[1], d = bx.max[2] - bx.min[2];
  const along = w >= d; // 长度方向沿世界 X
  let o;
  if (bx.kind === 'container') o = container(along ? w : d, along ? d : w, h, PAINTS[(bx.color || 0) % PAINTS.length]);
  else if (bx.kind === 'barrel') o = barrel(BARREL_PAINTS[(bx.color || 0) % BARREL_PAINTS.length], Math.random() * Math.PI * 2);
  else if (bx.kind === 'barrier') o = barrier(along ? w : d, along ? d : w, h, concrete);
  else return null;
  o.position.set((bx.min[0] + bx.max[0]) / 2, bx.min[1], (bx.min[2] + bx.max[2]) / 2);
  if (!along && bx.kind !== 'barrel') o.rotation.y = Math.PI / 2;
  if (bx.flip) o.rotation.y += Math.PI;
  return o;
}
export const PROP_KINDS = new Set(['container', 'barrel', 'barrier']);
