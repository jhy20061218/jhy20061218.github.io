// 第一人称武器模型 + 检视/攻击动画。枪是用侧面轮廓挤出 + 圆柱等零件拼出来的（不需要模型文件）。
// 约定：模型局部坐标 -Z 朝前，原点大致在握把处。
import * as THREE from './vendor/three.module.min.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { buildHand } from './hand.js?v=22';
import { mergeGeometries } from './vendor/BufferGeometryUtils.js';

// ---------- 材质 ----------
function canvasTexture(size, draw, srgb = true) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
// 木纹：枪托、护木、转轮握把
const woodMap = canvasTexture(256, (g, s) => {
  g.fillStyle = '#6a3d20';
  g.fillRect(0, 0, s, s);
  for (let i = 0; i < 90; i++) {
    const y = Math.random() * s;
    g.strokeStyle = `rgba(${Math.random() < 0.5 ? '40,18,6' : '150,95,55'},${0.15 + Math.random() * 0.3})`;
    g.lineWidth = 0.6 + Math.random() * 2;
    g.beginPath();
    g.moveTo(0, y);
    for (let x = 0; x <= s; x += 16) g.lineTo(x, y + Math.sin(x * 0.03 + i) * 3);
    g.stroke();
  }
});
// 防滑颗粒：聚合物握把
const stippleMap = canvasTexture(128, (g, s) => {
  g.fillStyle = '#808080';
  g.fillRect(0, 0, s, s);
  for (let i = 0; i < 2500; i++) {
    g.fillStyle = Math.random() < 0.5 ? '#5a5a5a' : '#a0a0a0';
    g.fillRect(Math.random() * s, Math.random() * s, 1.5, 1.5);
  }
}, false);
if (stippleMap) stippleMap.repeat.set(40, 40);
// 帆布弹袋
const canvasMap = canvasTexture(128, (g, s) => {
  g.fillStyle = '#5b6146';
  g.fillRect(0, 0, s, s);
  g.fillStyle = 'rgba(0,0,0,0)';
  for (let i = 0; i < s; i += 2) {
    g.fillStyle = 'rgba(0,0,0,0.12)';
    g.fillRect(i, 0, 1, s);
    g.fillStyle = 'rgba(255,255,255,0.05)';
    g.fillRect(0, i, s, 1);
  }
});

const std = (color, roughness, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
const M = {
  metal: std(0x3a3c40, 0.42, 0.55),          // 磷化钢 / 阳极氧化铝
  metal2: std(0x3a3c40, 0.42, 0.55, { side: THREE.DoubleSide }),
  metalDark: std(0x222326, 0.45, 0.5),
  steel: std(0x8c9096, 0.32, 0.9),             // 抛光钢（转轮、枪栓）
  barrel: std(0x2a2b2e, 0.35, 0.65),
  polymer: std(0x26272a, 0.7, 0, { bumpMap: stippleMap, bumpScale: 0.6 }),
  polymerSmooth: std(0x222326, 0.6, 0),
  tan: std(0x9b8462, 0.75, 0, { bumpMap: stippleMap, bumpScale: 0.5 }),
  od: std(0x4c5442, 0.78, 0, { bumpMap: stippleMap, bumpScale: 0.5 }),
  wood: std(0xffffff, 0.5, 0, { map: woodMap }),
  rubber: std(0x111214, 0.92, 0),
  canvas: std(0xffffff, 0.95, 0, { map: canvasMap }),
  brass: std(0xc49a4a, 0.3, 1),
  bore: new THREE.MeshBasicMaterial({ color: 0x030303 }),
  lens: std(0x2a4a6a, 0.05, 0.6, { transparent: true, opacity: 0.22, depthWrite: false }),
  scopeLens: std(0x1b3550, 0.04, 0.9),
  red: new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.15, 0.1) }), // HDR，后期泛光会让它发光
  fiber: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.8, 0.1) }),
};

// ---------- 几何辅助 ----------
function box(parent, w, h, d, x, y, z, mat = M.metal) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

// 沿 Z 轴的圆柱；r2 给了就是锥形（r 在前 -Z，r2 在后）
function tube(parent, r, len, x, y, z, mat = M.barrel, seg = 20, r2 = r, open = false) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r2, len, seg, 1, open), mat);
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

// 侧面轮廓挤出：pts 是 [z, y] 点列（侧视图），沿 X 挤出宽度 w，边缘倒角。真实枪械的外形基本都是这样的板件
function side(parent, pts, w, mat = M.metal, { bevel = 0.0025, x = 0 } = {}) {
  const s = new THREE.Shape();
  pts.forEach(([z, y], i) => (i ? s.lineTo(-z, y) : s.moveTo(-z, y)));
  const b = Math.min(bevel, w / 2 - 0.0005);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: w - 2 * b, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b * 0.8, bevelSegments: 2, curveSegments: 4,
  });
  geo.translate(0, 0, -(w - 2 * b) / 2);
  geo.rotateY(Math.PI / 2);
  const m = new THREE.Mesh(geo, mat);
  m.position.x = x;
  parent.add(m);
  return m;
}

// 皮卡汀尼导轨：底座 + 一排横齿
function rail(parent, z0, z1, y, w = 0.021, mat = M.metal) {
  const len = Math.abs(z1 - z0);
  const zc = (z0 + z1) / 2;
  box(parent, w * 0.8, 0.005, len, 0, y + 0.0025, zc, mat);
  for (let z = Math.min(z0, z1) + 0.004; z < Math.max(z0, z1) - 0.002; z += 0.01) {
    box(parent, w, 0.0045, 0.0052, 0, y + 0.0068, z, mat);
  }
}

function boreCap(parent, r, y, z) {
  const d = new THREE.Mesh(new THREE.CircleGeometry(r, 16), M.bore);
  d.rotation.y = Math.PI; // 朝前
  d.position.set(0, y, z - 0.0005);
  parent.add(d);
}

function ring(parent, r, t, x, y, z, mat = M.metal, seg = 28) {
  const m = new THREE.Mesh(new THREE.TorusGeometry(r, t, 8, seg), mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

// 弧形弹匣的侧面轮廓（以弹匣组的原点为中心）
function curvedMag(top, bottom, depth, curve) {
  const back = [];
  const front = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const y = top + (bottom - top) * t;
    const dz = -curve * t * t;
    back.push([depth / 2 + dz, y]);
    front.push([-depth / 2 + dz, y]);
  }
  return [...back, ...front.reverse()];
}

// 枪口火焰：正面一团 + 两片交叉的长焰，颜色是 HDR 的，配合泛光
const flashTex = canvasTexture(64, (g, s) => {
  const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(255,220,150,0.9)');
  gr.addColorStop(0.6, 'rgba(255,140,40,0.35)');
  gr.addColorStop(1, 'rgba(255,100,20,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, s, s);
});
function muzzleFlash() {
  const mat = new THREE.MeshBasicMaterial({
    map: flashTex, color: new THREE.Color(3.5, 2.6, 1.6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  const f = new THREE.Group();
  const front = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.13), mat);
  f.add(front);
  for (const a of [0, Math.PI / 2]) {
    const geo = new THREE.PlaneGeometry(0.07, 0.24);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, -0.09);
    const p = new THREE.Mesh(geo, mat);
    p.rotation.z = a;
    f.add(p);
  }
  f.visible = false;
  return f;
}

// 每把枪：{ sight(瞄具中心), muzzle, grip(右手), fore(左手), mag/pump/bolt/drum(会动的部件), rest, adsZ }
const GUN_BUILDERS = {
  // 突击步枪：AR 平台卡宾枪，沙色枪托护木，红点瞄具
  rifle(g) {
    // 上机匣 + 下机匣
    side(g, [[0.1, -0.018], [0.1, 0.03], [-0.17, 0.03], [-0.17, -0.018]], 0.05, M.metal);
    side(g, [[0.1, -0.018], [0.1, -0.05], [0.075, -0.058], [0.02, -0.058], [0.0, -0.046], [-0.045, -0.046], [-0.05, -0.064], [-0.112, -0.064], [-0.118, -0.046], [-0.14, -0.018]], 0.048, M.metal);
    box(g, 0.002, 0.018, 0.05, 0.0255, 0.008, -0.01, M.metalDark); // 抛壳窗盖
    tube(g, 0.0065, 0.028, 0.03, 0.016, 0.045, M.metal, 12); // 辅助推机柄
    box(g, 0.032, 0.008, 0.022, 0, 0.026, 0.108, M.metalDark); // 拉机柄
    side(g, [[0.035, -0.01], [0.028, -0.01], [0.031, 0.0], [0.038, 0.0]], 0.003, M.metalDark, { x: -0.0255 }); // 保险
    // 握把 + 扳机护圈 + 扳机
    side(g, [[0.062, -0.048], [0.036, -0.048], [0.058, -0.15], [0.07, -0.164], [0.1, -0.16], [0.092, -0.13], [0.086, -0.058]], 0.032, M.tan, { bevel: 0.006 });
    side(g, [[0.036, -0.058], [0.036, -0.088], [-0.03, -0.088], [-0.035, -0.06], [-0.029, -0.058], [-0.026, -0.083], [0.031, -0.083], [0.031, -0.058]], 0.012, M.metalDark, { bevel: 0.001 });
    side(g, [[0.008, -0.056], [0.0, -0.075], [0.005, -0.079], [0.013, -0.06]], 0.006, M.metalDark, { bevel: 0.001 });
    // 缓冲管 + 伸缩托
    tube(g, 0.015, 0.14, 0, 0.004, 0.17, M.metalDark);
    side(g, [[0.17, 0.028], [0.3, 0.032], [0.31, 0.026], [0.31, -0.088], [0.295, -0.094], [0.255, -0.05], [0.2, -0.032], [0.17, -0.02]], 0.044, M.tan, { bevel: 0.005 });
    side(g, [[0.307, 0.03], [0.322, 0.03], [0.322, -0.092], [0.307, -0.092]], 0.046, M.rubber, { bevel: 0.004 });
    side(g, [[0.2, -0.02], [0.27, -0.02], [0.27, -0.03], [0.2, -0.03]], 0.047, M.polymer, { bevel: 0.002 }); // 调节杆
    // 护木（八角形，M-LOK 槽）+ 导轨
    const hg = tube(g, 0.028, 0.21, 0, 0.007, -0.275, M.tan, 8);
    hg.rotation.y = Math.PI / 8;
    for (const z of [-0.205, -0.245, -0.285, -0.325]) {
      for (const sx of [-1, 1]) box(g, 0.003, 0.008, 0.026, sx * 0.0265, 0.007, z, M.metalDark);
      box(g, 0.008, 0.003, 0.026, 0, -0.0195, z, M.metalDark);
    }
    rail(g, 0.1, -0.38, 0.03);
    // 枪管 + 消焰器
    tube(g, 0.0095, 0.1, 0, 0.007, -0.43);
    tube(g, 0.0135, 0.05, 0, 0.007, -0.497, M.metalDark, 6);
    for (const a of [0, 1, 2, 3, 4, 5]) {
      const sl = box(g, 0.003, 0.012, 0.026, Math.cos(a) * 0.0125, 0.007 + Math.sin(a) * 0.0125, -0.5, M.bore);
      sl.rotation.z = a;
    }
    boreCap(g, 0.0075, 0.007, -0.522);
    // 弧形弹匣
    const mag = new THREE.Group();
    mag.position.set(0, -0.08, -0.08);
    side(mag, curvedMag(0.03, -0.12, 0.054, 0.03), 0.026, M.metal, { bevel: 0.002 });
    side(mag, [[0.03, -0.12], [-0.034, -0.12], [-0.036, -0.132], [0.032, -0.132]].map(([z, y]) => [z - 0.03, y]), 0.03, M.polymer, { bevel: 0.002 });
    for (const y of [-0.02, -0.05, -0.08]) box(mag, 0.027, 0.002, 0.045, 0, y, -0.03 * ((0.03 - y) / 0.15) ** 2, M.metalDark);
    g.add(mag);
    // 红点：底座 + 镜筒 + 前后镜框 + 镜片 + 亮度旋钮
    box(g, 0.028, 0.012, 0.045, 0, 0.046, -0.06, M.metalDark);
    box(g, 0.022, 0.012, 0.034, 0, 0.056, -0.06, M.metal);
    tube(g, 0.021, 0.05, 0, 0.083, -0.06, M.metal2, 28, 0.021, true);
    ring(g, 0.0215, 0.0035, 0, 0.083, -0.036, M.metal);
    ring(g, 0.0215, 0.0035, 0, 0.083, -0.084, M.metal);
    tube(g, 0.007, 0.012, 0.026, 0.083, -0.06, M.metalDark, 14).rotation.set(0, 0, Math.PI / 2);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.0205, 24), M.lens);
    lens.position.set(0, 0.083, -0.083);
    g.add(lens);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.0016, 12), M.red);
    dot.position.set(0, 0.083, -0.08);
    g.add(dot);
    return { sight: [0, 0.083, -0.06], muzzle: [0, 0.007, -0.53], grip: [0, -0.109, 0.066], gr: [0.017, 0.026], fore: [0, 0.004, -0.33], lr: 0.03, mag };
  },

  // 冲锋枪：紧凑的聚合物冲锋枪，弧形弹匣，觇孔照门
  smg(g) {
    tube(g, 0.027, 0.27, 0, 0.012, -0.035, M.metal, 22); // 圆管机匣
    tube(g, 0.028, 0.012, 0, 0.012, 0.1, M.metalDark, 22);
    side(g, [[0.095, 0.0], [0.095, -0.044], [0.045, -0.05], [0.02, -0.04], [-0.07, -0.04], [-0.08, -0.01], [-0.08, 0.0]], 0.044, M.polymer, { bevel: 0.004 });
    side(g, [[0.052, -0.044], [0.03, -0.044], [0.046, -0.136], [0.06, -0.15], [0.087, -0.146], [0.082, -0.12], [0.078, -0.05]], 0.032, M.polymer, { bevel: 0.006 });
    side(g, [[0.03, -0.048], [0.03, -0.072], [-0.03, -0.072], [-0.034, -0.05], [-0.028, -0.048], [-0.025, -0.067], [0.025, -0.067], [0.025, -0.048]], 0.012, M.polymer, { bevel: 0.001 });
    side(g, [[0.004, -0.044], [-0.003, -0.062], [0.002, -0.066], [0.009, -0.048]], 0.006, M.metalDark, { bevel: 0.001 });
    // 护木
    side(g, [[-0.08, 0.004], [-0.08, -0.036], [-0.22, -0.034], [-0.232, -0.02], [-0.232, 0.004]], 0.05, M.polymer, { bevel: 0.006 });
    for (const z of [-0.11, -0.14, -0.17, -0.2]) for (const sx of [-1, 1]) box(g, 0.003, 0.006, 0.018, sx * 0.025, -0.016, z, M.metalDark);
    // 枪管、枪口
    tube(g, 0.0105, 0.07, 0, 0.012, -0.265);
    tube(g, 0.0125, 0.02, 0, 0.012, -0.3, M.metalDark, 6);
    boreCap(g, 0.0065, 0.012, -0.31);
    // 拉机柄管 + 拉机柄
    tube(g, 0.008, 0.2, 0, 0.042, -0.13, M.metalDark, 12);
    box(g, 0.022, 0.007, 0.01, -0.016, 0.042, -0.19, M.metalDark);
    // 照门：两侧护耳 + 觇孔环（中间是空的，开镜能看穿）
    box(g, 0.03, 0.008, 0.02, 0, 0.042, 0.07, M.metalDark);
    for (const sx of [-1, 1]) box(g, 0.004, 0.026, 0.014, sx * 0.012, 0.055, 0.07, M.metalDark);
    ring(g, 0.0065, 0.0018, 0, 0.055, 0.07, M.metalDark, 20);
    // 准星：护圈 + 柱
    box(g, 0.02, 0.008, 0.016, 0, 0.043, -0.2, M.metalDark);
    ring(g, 0.0105, 0.0018, 0, 0.055, -0.2, M.metalDark, 20);
    box(g, 0.0028, 0.011, 0.004, 0, 0.0495, -0.2, M.metalDark);
    // 折叠枪托（收起状态的两根钢杆 + 托板）
    for (const sx of [-1, 1]) tube(g, 0.0045, 0.17, sx * 0.019, 0.004, 0.18, M.metalDark, 10);
    side(g, [[0.255, 0.028], [0.27, 0.028], [0.27, -0.07], [0.255, -0.07]], 0.05, M.polymer, { bevel: 0.004 });
    const mag = new THREE.Group();
    mag.position.set(0, -0.11, -0.09);
    side(mag, curvedMag(0.07, -0.1, 0.042, 0.035), 0.028, M.metal, { bevel: 0.002 });
    side(mag, [[0.024, -0.1], [-0.026, -0.1], [-0.027, -0.11], [0.025, -0.11]].map(([z, y]) => [z - 0.035, y]), 0.032, M.polymer, { bevel: 0.002 });
    g.add(mag);
    return { sight: [0, 0.055, -0.03], muzzle: [0, 0.012, -0.315], grip: [0, -0.104, 0.058], gr: [0.017, 0.026], fore: [0.004, -0.017, -0.2], lr: 0.027, mag };
  },

  // 泵动霰弹枪：木质枪托和护木，鬼环照门
  shotgun(g) {
    side(g, [[0.075, 0.03], [-0.12, 0.03], [-0.132, 0.02], [-0.132, -0.042], [0.075, -0.042], [0.085, -0.02]], 0.05, M.metal);
    box(g, 0.002, 0.022, 0.06, 0.0255, 0.008, -0.04, M.metalDark); // 抛壳窗
    side(g, [[0.04, -0.042], [0.04, -0.07], [-0.03, -0.07], [-0.036, -0.044], [-0.03, -0.042], [-0.026, -0.064], [0.034, -0.064], [0.034, -0.042]], 0.012, M.metal, { bevel: 0.001 });
    side(g, [[0.008, -0.042], [0.0, -0.06], [0.005, -0.064], [0.013, -0.046]], 0.006, M.metalDark, { bevel: 0.001 });
    tube(g, 0.0125, 0.48, 0, 0.008, -0.36);
    box(g, 0.007, 0.004, 0.46, 0, 0.022, -0.36, M.metalDark); // 通风瞄准肋
    boreCap(g, 0.0095, 0.008, -0.6);
    tube(g, 0.012, 0.4, 0, -0.024, -0.32, M.metalDark);
    tube(g, 0.0135, 0.02, 0, -0.024, -0.525, M.metal);
    box(g, 0.01, 0.034, 0.01, 0, -0.008, -0.51, M.metalDark); // 枪管箍
    // 木质枪托（带手枪握把）+ 橡胶托底板
    side(g, [[0.075, 0.03], [0.38, 0.004], [0.38, -0.1], [0.2, -0.062], [0.152, -0.066], [0.132, -0.142], [0.096, -0.142], [0.09, -0.06], [0.075, -0.042]], 0.042, M.wood, { bevel: 0.007 });
    side(g, [[0.378, 0.007], [0.4, 0.007], [0.4, -0.104], [0.378, -0.104]], 0.044, M.rubber, { bevel: 0.004 });
    // 泵动护木：带防滑槽
    const pump = new THREE.Group();
    pump.position.set(0, -0.045, -0.3);
    tube(pump, 0.023, 0.15, 0, 0.021, 0, M.wood, 20);
    for (let i = 0; i < 7; i++) ring(pump, 0.0228, 0.0022, 0, 0.021, -0.06 + i * 0.02, M.metalDark, 20);
    g.add(pump);
    // 鬼环照门 + 护耳 + 光纤准星
    box(g, 0.012, 0.032, 0.016, 0, 0.045, -0.02, M.metalDark);
    for (const sx of [-1, 1]) box(g, 0.004, 0.03, 0.016, sx * 0.017, 0.067, -0.02, M.metalDark);
    ring(g, 0.011, 0.0025, 0, 0.072, -0.02, M.metalDark, 24);
    box(g, 0.005, 0.045, 0.01, 0, 0.046, -0.57, M.metalDark);
    box(g, 0.0035, 0.0035, 0.009, 0, 0.0705, -0.57, M.fiber);
    return { sight: [0, 0.072, -0.02], muzzle: [0, 0.008, -0.61], adsZ: 0.5, grip: [0, -0.104, 0.117], gr: [0.022, 0.033], fore: [0, -0.024, -0.3], lr: 0.025, pump, shells: true };
  },

  // 栓动狙击枪：绿色聚合物枪托，长瞄准镜，枪口制退器
  sniper(g) {
    tube(g, 0.022, 0.26, 0, 0.015, -0.02, M.metal, 24);
    box(g, 0.002, 0.016, 0.06, 0.0215, 0.02, 0.0, M.metalDark);
    const brl = tube(g, 0.011, 0.55, 0, 0.015, -0.42, M.barrel, 20, 0.017);
    brl.userData.barrel = true;
    tube(g, 0.0165, 0.065, 0, 0.015, -0.725, M.metalDark, 16);
    for (const sx of [-1, 1]) for (const z of [-0.712, -0.73, -0.748]) box(g, 0.004, 0.014, 0.01, sx * 0.016, 0.015, z, M.bore);
    boreCap(g, 0.006, 0.015, -0.758);
    // 枪托（整体轮廓，带拇指孔式握把和高贴腮）
    side(g, [[-0.42, 0.0], [0.04, 0.0], [0.06, -0.016], [0.13, -0.016], [0.16, 0.026], [0.42, 0.03], [0.432, 0.024], [0.432, -0.1], [0.415, -0.106], [0.25, -0.072], [0.18, -0.072], [0.162, -0.152], [0.12, -0.152], [0.092, -0.062], [0.0, -0.062], [-0.4, -0.05], [-0.42, -0.035]], 0.056, M.od, { bevel: 0.008 });
    side(g, [[0.43, 0.027], [0.448, 0.027], [0.448, -0.103], [0.43, -0.103]], 0.058, M.rubber, { bevel: 0.004 });
    side(g, [[0.05, -0.062], [0.05, -0.088], [-0.02, -0.088], [-0.026, -0.064], [-0.02, -0.062], [-0.016, -0.083], [0.045, -0.083], [0.045, -0.062]], 0.012, M.metalDark, { bevel: 0.001 });
    side(g, [[0.018, -0.06], [0.011, -0.076], [0.016, -0.08], [0.023, -0.064]], 0.006, M.steel, { bevel: 0.001 });
    // 瞄准镜：镜筒、物镜/目镜钟形罩、调节塔、镜圈
    tube(g, 0.0155, 0.3, 0, 0.085, -0.07, M.metalDark, 28);
    tube(g, 0.027, 0.05, 0, 0.085, -0.245, M.metalDark, 28, 0.0155);
    tube(g, 0.027, 0.045, 0, 0.085, -0.292, M.metalDark, 28);
    tube(g, 0.0155, 0.03, 0, 0.085, 0.095, M.metalDark, 28, 0.021);
    tube(g, 0.021, 0.05, 0, 0.085, 0.135, M.rubber, 28);
    const lensF = new THREE.Mesh(new THREE.CircleGeometry(0.024, 28), M.scopeLens);
    lensF.rotation.y = Math.PI;
    lensF.position.set(0, 0.085, -0.3145);
    g.add(lensF);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.022, 18), M.metal);
    top.position.set(0, 0.109, -0.07);
    g.add(top);
    const sideT = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.02, 18), M.metal);
    sideT.rotation.z = Math.PI / 2;
    sideT.position.set(0.024, 0.085, -0.07);
    g.add(sideT);
    for (const z of [-0.14, 0.02]) {
      ring(g, 0.017, 0.004, 0, 0.085, z, M.metal, 24);
      box(g, 0.02, 0.04, 0.016, 0, 0.052, z, M.metal);
    }
    rail(g, 0.08, -0.16, 0.035, 0.02);
    // 拉机柄（会动）
    const bolt = new THREE.Group();
    bolt.position.set(0.05, 0.02, 0.06);
    tube(bolt, 0.0042, 0.045, -0.006, 0, 0, M.steel, 10).rotation.set(0, 0, Math.PI / 2);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.0095, 14, 10), M.metalDark);
    knob.position.set(0.018, -0.006, 0);
    bolt.add(knob);
    g.add(bolt);
    const mag = new THREE.Group();
    mag.position.set(0, -0.06, -0.06);
    side(mag, [[0.034, 0.0], [-0.034, 0.0], [-0.038, -0.032], [0.038, -0.032]], 0.04, M.metalDark, { bevel: 0.002 });
    g.add(mag);
    // 折叠两脚架
    for (const sx of [-1, 1]) tube(g, 0.004, 0.17, sx * 0.012, -0.058, -0.3, M.metalDark, 8);
    box(g, 0.03, 0.012, 0.025, 0, -0.054, -0.39, M.metalDark);
    return { sight: [0, 0.085, -0.06], muzzle: [0, 0.015, -0.76], grip: [0, -0.104, 0.13], gr: [0.029, 0.044], fore: [0.004, -0.038, -0.33], lr: 0.03, mag, bolt };
  },

  // 轻机枪：带孔散热罩、供弹盖、帆布弹袋
  lmg(g) {
    side(g, [[0.2, 0.04], [-0.17, 0.04], [-0.18, 0.02], [-0.18, -0.062], [0.2, -0.062]], 0.07, M.metal);
    side(g, [[0.13, 0.04], [0.13, 0.056], [-0.05, 0.056], [-0.09, 0.046], [-0.09, 0.04]], 0.068, M.metalDark); // 供弹盖
    box(g, 0.004, 0.02, 0.08, 0.036, 0.0, 0.0, M.metalDark);
    box(g, 0.012, 0.024, 0.09, 0.05, 0.002, -0.08, M.polymer); // 侧面提把
    // 散热罩（一排排散热孔）+ 枪管 + 消焰器
    tube(g, 0.026, 0.28, 0, 0.005, -0.32, M.metalDark, 18);
    for (let i = 0; i < 7; i++) for (const a of [0.5, 1.6, 2.6, -0.5, -1.6, -2.6]) {
      const h = new THREE.Mesh(new THREE.CircleGeometry(0.0045, 10), M.bore);
      h.position.set(Math.sin(a) * 0.0262, 0.005 + Math.cos(a) * 0.0262, -0.2 - i * 0.036);
      h.lookAt(h.position.x * 3, (h.position.y - 0.005) * 3 + 0.005, h.position.z);
      g.add(h);
    }
    tube(g, 0.012, 0.1, 0, 0.005, -0.5);
    tube(g, 0.0155, 0.045, 0, 0.005, -0.565, M.metalDark, 6);
    boreCap(g, 0.009, 0.005, -0.588);
    // 下护木 + 收起的两脚架
    side(g, [[-0.08, -0.01], [-0.08, -0.062], [-0.31, -0.058], [-0.32, -0.03], [-0.32, -0.01]], 0.062, M.polymer, { bevel: 0.006 });
    for (const sx of [-1, 1]) tube(g, 0.005, 0.2, sx * 0.016, -0.07, -0.42, M.metalDark, 8);
    // 握把 + 扳机护圈
    side(g, [[0.1, -0.06], [0.074, -0.06], [0.098, -0.172], [0.112, -0.186], [0.144, -0.18], [0.136, -0.15], [0.13, -0.062]], 0.034, M.polymer, { bevel: 0.006 });
    side(g, [[0.074, -0.062], [0.074, -0.094], [0.005, -0.094], [0.0, -0.066], [0.006, -0.062], [0.01, -0.089], [0.069, -0.089], [0.069, -0.062]], 0.014, M.metalDark, { bevel: 0.001 });
    side(g, [[0.046, -0.06], [0.038, -0.079], [0.043, -0.083], [0.051, -0.064]], 0.006, M.metalDark, { bevel: 0.001 });
    // 枪托
    side(g, [[0.2, 0.032], [0.4, 0.026], [0.412, 0.02], [0.412, -0.1], [0.395, -0.106], [0.3, -0.072], [0.2, -0.054]], 0.055, M.polymer, { bevel: 0.007 });
    side(g, [[0.41, 0.022], [0.426, 0.022], [0.426, -0.102], [0.41, -0.102]], 0.057, M.rubber, { bevel: 0.004 });
    // 高位觇孔照门 + 准星
    box(g, 0.012, 0.04, 0.02, 0, 0.065, 0.1, M.metalDark);
    ring(g, 0.012, 0.003, 0, 0.095, 0.1, M.metalDark, 24);
    box(g, 0.022, 0.016, 0.02, 0, 0.038, -0.35, M.metalDark);
    box(g, 0.005, 0.05, 0.008, 0, 0.07, -0.35, M.metalDark);
    for (const sx of [-1, 1]) box(g, 0.003, 0.04, 0.012, sx * 0.011, 0.066, -0.35, M.metalDark);
    // 帆布弹袋（会被换下来）+ 露在外面的弹链
    const mag = new THREE.Group();
    mag.position.set(0, -0.12, -0.05);
    side(mag, [[0.068, 0.052], [-0.068, 0.052], [-0.072, -0.04], [-0.062, -0.058], [0.062, -0.058], [0.072, -0.04]], 0.1, M.canvas, { bevel: 0.01 });
    side(mag, [[0.07, 0.06], [-0.07, 0.06], [-0.072, 0.035], [0.072, 0.035]], 0.104, M.canvas, { bevel: 0.006 });
    box(mag, 0.03, 0.02, 0.004, 0, 0.02, -0.075, M.rubber);
    for (let i = 0; i < 5; i++) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.05, 10), M.brass);
      c.rotation.z = Math.PI / 2;
      c.position.set(-0.03, 0.066 + i * 0.002, 0.03 - i * 0.012);
      mag.add(c);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.0045, 0.012, 10), M.metal);
      tip.rotation.z = Math.PI / 2;
      tip.position.set(-0.061, 0.066 + i * 0.002, 0.03 - i * 0.012);
      mag.add(tip);
    }
    g.add(mag);
    return { sight: [0, 0.095, 0.1], muzzle: [0, 0.005, -0.59], adsZ: 0.42, grip: [0, -0.124, 0.113], gr: [0.018, 0.029], fore: [0.004, -0.042, -0.26], lr: 0.033, mag };
  },

  // 手枪：聚合物枪身 + 钢制套筒，套筒后部防滑纹
  pistol(g) {
    side(g, [[0.05, 0.03], [-0.145, 0.03], [-0.153, 0.021], [-0.153, -0.012], [0.05, -0.012]], 0.031, M.metal, { bevel: 0.003 });
    for (let i = 0; i < 7; i++) for (const sx of [-1, 1]) box(g, 0.002, 0.028, 0.0025, sx * 0.0156, 0.009, 0.018 + i * 0.0045, M.metalDark);
    box(g, 0.012, 0.002, 0.04, 0.006, 0.0305, -0.045, M.metalDark); // 抛壳口
    box(g, 0.018, 0.001, 0.03, 0, 0.0308, -0.01, M.metalDark);
    tube(g, 0.0072, 0.004, 0, 0.007, -0.153, M.steel, 14);
    boreCap(g, 0.0048, 0.007, -0.155);
    side(g, [[0.055, -0.012], [-0.15, -0.012], [-0.15, -0.032], [-0.04, -0.032], [0.05, -0.03]], 0.029, M.polymer, { bevel: 0.002 });
    for (let z = -0.14; z < -0.08; z += 0.01) box(g, 0.026, 0.004, 0.005, 0, -0.035, z, M.polymer);
    side(g, [[-0.033, -0.03], [-0.042, -0.06], [-0.035, -0.067], [0.012, -0.067], [0.012, -0.061], [-0.03, -0.061], [-0.036, -0.056], [-0.027, -0.03]], 0.02, M.polymer, { bevel: 0.0015 });
    side(g, [[-0.004, -0.031], [-0.011, -0.05], [-0.006, -0.056], [0.001, -0.04]], 0.006, M.metalDark, { bevel: 0.001 });
    side(g, [[0.01, -0.03], [0.07, -0.022], [0.075, -0.035], [0.058, -0.05], [0.08, -0.14], [0.072, -0.15], [0.035, -0.15], [0.03, -0.14], [0.012, -0.065], [0.002, -0.045]], 0.032, M.polymer, { bevel: 0.005 });
    // 照门（两个柱）+ 准星
    for (const sx of [-1, 1]) box(g, 0.0055, 0.009, 0.008, sx * 0.0065, 0.0335, 0.038, M.metalDark);
    box(g, 0.022, 0.003, 0.008, 0, 0.031, 0.038, M.metalDark);
    box(g, 0.0038, 0.008, 0.007, 0, 0.034, -0.14, M.metalDark);
    const mag = new THREE.Group();
    mag.position.set(0, -0.13, 0.045);
    mag.rotation.x = 0.2;
    box(mag, 0.025, 0.11, 0.03, 0, 0.055, 0, M.metalDark);
    side(mag, [[0.026, 0.0], [-0.026, 0.0], [-0.028, -0.012], [0.028, -0.012]], 0.034, M.polymer, { bevel: 0.002 });
    g.add(mag);
    return { sight: [0, 0.033, -0.04], muzzle: [0, 0.007, -0.16], rest: [0.12, -0.1, -0.4], grip: [0, -0.094, 0.033], gr: [0.017, 0.029], fore: [0.014, -0.083, 0.025], mag, pistol: true };
  },

  // 左轮：不锈钢枪身，带凹槽的转轮，木握把
  revolver(g) {
    tube(g, 0.011, 0.19, 0, 0.014, -0.165, M.steel, 20);
    box(g, 0.009, 0.008, 0.19, 0, 0.026, -0.165, M.steel); // 顶部通风肋
    box(g, 0.016, 0.016, 0.17, 0, 0.0, -0.155, M.steel);   // 退壳杆护罩
    boreCap(g, 0.0062, 0.014, -0.26);
    side(g, [[-0.244, 0.03], [-0.256, 0.03], [-0.256, 0.042], [-0.249, 0.042]], 0.0045, M.steel, { bevel: 0.0008 });
    box(g, 0.0025, 0.004, 0.003, 0, 0.0408, -0.252, M.fiber);
    side(g, [[0.04, 0.03], [-0.075, 0.03], [-0.075, -0.03], [-0.005, -0.035], [0.03, -0.03], [0.06, -0.005], [0.06, 0.015]], 0.034, M.steel, { bevel: 0.002 });
    side(g, [[0.04, 0.02], [0.056, 0.046], [0.066, 0.046], [0.052, 0.015]], 0.008, M.metalDark, { bevel: 0.001 }); // 击锤
    side(g, [[0.03, -0.03], [0.025, -0.06], [-0.022, -0.06], [-0.026, -0.033], [-0.02, -0.032], [-0.017, -0.055], [0.02, -0.055], [0.024, -0.03]], 0.012, M.steel, { bevel: 0.001 });
    side(g, [[0.004, -0.032], [-0.003, -0.05], [0.002, -0.054], [0.009, -0.036]], 0.006, M.metalDark, { bevel: 0.001 });
    for (const sx of [-1, 1]) box(g, 0.004, 0.006, 0.008, sx * 0.006, 0.035, 0.03, M.metalDark);
    side(g, [[0.035, -0.025], [0.065, -0.01], [0.09, -0.13], [0.075, -0.142], [0.045, -0.142], [0.04, -0.12], [0.025, -0.04]], 0.04, M.wood, { bevel: 0.007 });
    // 转轮：6 条凹槽 + 后面 6 个弹膛（能看到黄铜弹底）
    const drum = new THREE.Group();
    drum.position.set(0, -0.002, -0.04);
    tube(drum, 0.032, 0.058, 0, 0, 0, M.steel, 30);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const f = box(drum, 0.007, 0.004, 0.04, Math.cos(a) * 0.0305, Math.sin(a) * 0.0305, -0.004, M.metalDark);
      f.rotation.z = a + Math.PI / 2;
      const b = Math.PI * 2 * i / 6;
      const c = new THREE.Mesh(new THREE.CircleGeometry(0.0062, 14), M.brass);
      c.position.set(Math.cos(b) * 0.02, Math.sin(b) * 0.02, 0.0295);
      drum.add(c);
    }
    g.add(drum);
    return { sight: [0, 0.036, -0.04], muzzle: [0, 0.014, -0.262], rest: [0.12, -0.1, -0.4], grip: [0, -0.089, 0.053], gr: [0.021, 0.029], fore: [0.014, -0.078, 0.045], drum, pistol: true };
  },
};

// 把枪身上不会动的零件按材质合并成少数几个网格（几百个小零件 → 每把枪十来次绘制）
function mergeStatic(g, keep) {
  const byMat = new Map();
  for (const c of [...g.children]) {
    if (!c.isMesh || keep.has(c)) continue;
    c.updateMatrix();
    let geo = c.geometry.clone().applyMatrix4(c.matrix);
    if (geo.index) geo = geo.toNonIndexed();
    for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
    if (!byMat.has(c.material)) byMat.set(c.material, []);
    byMat.get(c.material).push(geo);
    g.remove(c);
    c.geometry.dispose();
  }
  for (const [mat, geos] of byMat) {
    const merged = mergeGeometries(geos, false);
    if (merged) g.add(new THREE.Mesh(merged, mat));
  }
}

// ---------- 手 ----------
// 手是真实的蒙皮手模型（见 hand.js，半指皮手套），这里是前臂：手套护腕 + 卷起的袖口 + 有褶皱的布袖子
// 迷彩布纹：底色 + 细斜纹 + 不规则色块
const clothMap = canvasTexture(256, (g, s) => {
  g.fillStyle = '#5b6148';
  g.fillRect(0, 0, s, s);
  const blobs = ['#4a5039', '#6e6a50', '#3f4433', '#7a7458'];
  for (let i = 0; i < 70; i++) {
    g.fillStyle = blobs[i % blobs.length];
    g.globalAlpha = 0.55;
    g.beginPath();
    const x = Math.random() * s, y = Math.random() * s, r = 8 + Math.random() * 22;
    for (let k = 0; k <= 12; k++) {
      const t = (k / 12) * Math.PI * 2, rr = r * (0.6 + Math.random() * 0.6);
      g.lineTo(x + Math.cos(t) * rr * 1.6, y + Math.sin(t) * rr);
    }
    g.fill();
  }
  g.globalAlpha = 0.12;
  g.strokeStyle = '#000';
  for (let i = -s; i < s; i += 3) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + s, s); g.stroke(); }
  g.globalAlpha = 1;
});
const HAND = {
  sleeve: new THREE.MeshStandardMaterial({ color: 0xffffff, map: clothMap, roughness: 0.95 }),
  glove: new THREE.MeshStandardMaterial({ color: 0x4a3e33, roughness: 0.62 }),
  strap: new THREE.MeshStandardMaterial({ color: 0x2a2724, roughness: 0.8 }),
};

const smooth01 = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };

// 把拳头摆到某个位置：axis 是柄的方向（拇指那头），wristDir 是手腕大致朝向
const _m = new THREE.Matrix4();
function placeFist(fist, pos, axis, wristDir) {
  const y = new THREE.Vector3(...axis).normalize();
  const z0 = new THREE.Vector3(...wristDir);
  const x = new THREE.Vector3().crossVectors(y, z0).normalize();
  const z = new THREE.Vector3().crossVectors(x, y).normalize();
  _m.makeBasis(x, y, z);
  fist.quaternion.setFromRotationMatrix(_m);
  fist.position.set(...pos);
}

// 按“柄方向 + 手背朝向”摆手（手腕方向由 tilt 决定，顺着前臂）
function placeByBack(fist, pos, axis, back) {
  const y = new THREE.Vector3(...axis).normalize();
  const x = new THREE.Vector3(...back);
  x.addScaledVector(y, -x.dot(y)).normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  _m.makeBasis(x, y, z);
  fist.quaternion.setFromRotationMatrix(_m);
  fist.position.set(...pos);
}

export function buildGun(id, { hands = true } = {}) {
  const group = new THREE.Group();
  const spec = GUN_BUILDERS[id](group);
  mergeStatic(group, new Set());
  const flash = muzzleFlash();
  flash.position.set(...spec.muzzle);
  group.add(flash);
  const sight = new THREE.Vector3(...spec.sight);
  // 开镜时把瞄具中心放到镜头正前方 adsZ 米处（长枪放远一点，枪身才不会挡住画面）
  const ads = new THREE.Vector3(0, -sight.y, -(spec.adsZ || 0.36) - sight.z);
  const rest = new THREE.Vector3(...(spec.rest || [0.2, -0.2, -0.45]));
  const vm = {
    id, kind: 'gun', group, flash, ads, rest, muzzle: new THREE.Vector3(...spec.muzzle),
    grip: new THREE.Vector3(...spec.grip), fore: new THREE.Vector3(...spec.fore),
    mag: spec.mag || null, magRest: spec.mag ? spec.mag.position.clone() : null,
    pump: spec.pump || null, pumpRest: spec.pump ? spec.pump.position.clone() : null,
    bolt: spec.bolt || null, boltRest: spec.bolt ? spec.bolt.position.clone() : null,
    drum: spec.drum || null, drumRest: spec.drum ? spec.drum.position.clone() : null,
    shells: !!spec.shells, pistol: !!spec.pistol,
  };
  if (spec.shells) {
    // 换弹时左手拿着的霰弹
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.06, 10), new THREE.MeshStandardMaterial({ color: 0xb02020, roughness: 0.5 }));
    shell.rotation.x = Math.PI / 2;
    shell.visible = false;
    group.add(shell);
    vm.shell = shell;
  }
  if (hands) {
    // 右手：握把截面是扁长的椭圆（gr = [左右半宽, 前后半长]，用射线量出来的），手背朝右贴着握把右侧，手指绕过前面
    const [gx, gz] = spec.gr || [0.017, 0.017];
    const r = buildHand(gx + 0.001, { rz: gz + 0.001 });
    placeFist(r, spec.grip, [0, 1, spec.pistol ? -0.25 : -0.2], [0, -0.4, 1]);
    group.add(r);
    // 左手是镜像的右手，拇指那头在 -Y，所以柄的方向反过来传
    // 手枪：手背朝左，手心贴在握把左侧，手指绕到前面包住右手手指（握的圆心在握把右前方，半径大一圈），拇指沿枪身左侧朝前
    // 步枪类：按实测的护木粗细（spec.lr）握住，手背朝下，拇指在左侧朝前，手指从右侧绕上来；护木斜穿手心（tilt）让手腕顺着前臂
    const l = buildHand(spec.pistol ? 0.036 : spec.lr || 0.03, { left: true, tilt: spec.pistol ? 0.3 : 0.55 });
    if (spec.pistol) placeByBack(l, spec.fore, [0, -1, 0.25], [-1, -0.2, 0.3]);
    else placeByBack(l, spec.fore, [0, 0, 1], [0.3, -1, 0]);
    group.add(l);
    vm.handR = r;
    vm.handL = l;
    vm.handLRest = l.position.clone();
  }
  return vm;
}

// ---------- 前臂 ----------
// 前臂不挂在武器上：每帧从手腕连到画面外的“手肘”点，这样不管武器怎么转，手和胳膊都是接上的。
// 前臂是沿一条曲线放样的椭圆管：先顺着手腕自己的朝向伸出去（和手掌的截面对齐，所以不会断开），
// 再平滑地弯向手肘。截面宽方向跟着手掌，粗细跟着手的缩放（刀的模型放大了 1.2 倍）。
const ELBOW_R = new THREE.Vector3(0.36, -0.5, 0.12);
const ELBOW_L = new THREE.Vector3(-0.3, -0.55, 0.02);
const SEG = 28;
// 一个零件：沿曲线从 s0 到 s1（米，从手腕点算起），prof(u) -> [半宽, 半厚]，wr(u, 角度) 是褶皱
function armPart(mat, rings, prof, wr = null, uvScale = [1, 1]) {
  const n = (rings + 1) * (SEG + 1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  const uv = [], idx = [];
  for (let i = 0; i <= rings; i++) for (let j = 0; j <= SEG; j++) uv.push((j / SEG) * uvScale[0], (i / rings) * uvScale[1]);
  for (let i = 0; i < rings; i++) for (let j = 0; j < SEG; j++) {
    const p = i * (SEG + 1) + j, q = p + SEG + 1;
    idx.push(p, p + 1, q, p + 1, q + 1, q);
  }
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.userData = { rings, prof, wr };
  return mesh;
}
function forearmMesh() {
  const g = new THREE.Group();
  const parts = [
    // 手套护腕：从手腕里面一点开始，往后稍微张开
    { range: [-0.012, 0.048], mesh: armPart(HAND.glove, 8, (u) => [0.0285 + 0.004 * u, 0.0205 + 0.0045 * u]) },
    // 魔术贴腕带
    { range: [0.026, 0.042], mesh: armPart(HAND.strap, 4, () => [0.0335, 0.0258], (u) => 0.04 * Math.sin(Math.PI * u)) },
    // 卷起的袖口
    { range: [0.04, 0.08], mesh: armPart(HAND.sleeve, 10, (u) => {
      const bulge = Math.sin(Math.PI * u);
      return [0.035 + 0.009 * bulge + 0.003 * u, 0.029 + 0.008 * bulge + 0.003 * u];
    }, (u, th) => 0.05 * Math.sin(th * 5 + 1.3) * Math.sin(Math.PI * u), [3, 0.4]) },
    // 袖子：一直到手肘，越往后越粗越圆，带几道斜褶
    { range: [0.075, null], mesh: armPart(HAND.sleeve, 30, (u) => [0.039 + 0.016 * smooth01(u * 1.6), 0.033 + 0.02 * smooth01(u * 1.4)],
      (u, th) => (0.045 * Math.sin(th * 3 + u * 9) + 0.03 * Math.sin(th * 7 - u * 15)) * smooth01(u * 6) * (1 - 0.6 * u), [3, 5]) },
  ];
  for (const p of parts) g.add(p.mesh);
  g.userData.parts = parts;
  g.visible = false;
  return g;
}

// 曲线：手腕点往手里退一点 -> 顺着手腕方向直伸 STRAIGHT -> 二次贝塞尔弯到手肘。
// 沿曲线用平行移动的标架（截面不会自己拧起来）
const CURVE_N = 40;
function makeCurve() {
  const P = [], X = [], Z = [], S = new Float32Array(CURVE_N + 1);
  for (let i = 0; i <= CURVE_N; i++) { P.push(new THREE.Vector3()); X.push(new THREE.Vector3()); Z.push(new THREE.Vector3()); }
  return { P, X, Z, S, len: 0 };
}
const _A = new THREE.Vector3(), _C = new THREE.Vector3(), _T = new THREE.Vector3(), _T2 = new THREE.Vector3();
function buildCurve(c, w, t0, x0, elbow, sc) {
  const back = 0.02 * sc, straight = 0.05 * sc;
  _A.copy(w).addScaledVector(t0, straight);
  const span = _A.distanceTo(elbow);
  _C.copy(_A).addScaledVector(t0, Math.min(0.15, span * 0.35));
  const NS = 6; // 直的部分用几个点
  for (let i = 0; i <= CURVE_N; i++) {
    if (i <= NS) c.P[i].copy(w).addScaledVector(t0, -back + ((back + straight) * i) / NS);
    else {
      const u = (i - NS) / (CURVE_N - NS), v = 1 - u;
      c.P[i].set(0, 0, 0).addScaledVector(_A, v * v).addScaledVector(_C, 2 * u * v).addScaledVector(elbow, u * u);
    }
  }
  c.S[0] = -back;
  for (let i = 1; i <= CURVE_N; i++) c.S[i] = c.S[i - 1] + c.P[i].distanceTo(c.P[i - 1]);
  c.len = c.S[CURVE_N];
  for (let i = 0; i <= CURVE_N; i++) {
    if (i === 0) _T.copy(t0);
    else if (i === CURVE_N) _T.subVectors(c.P[i], c.P[i - 1]).normalize();
    else _T.subVectors(c.P[i + 1], c.P[i - 1]).normalize();
    const prev = i === 0 ? x0 : c.X[i - 1];
    c.X[i].copy(prev).addScaledVector(_T, -prev.dot(_T));
    if (c.X[i].lengthSq() < 1e-8) c.X[i].set(1, 0, 0).addScaledVector(_T, -_T.x);
    c.X[i].normalize();
    c.Z[i].crossVectors(c.X[i], _T);
  }
}
const _ep = new THREE.Vector3(), _ex = new THREE.Vector3(), _ez = new THREE.Vector3();
function evalCurve(c, s) {
  let i = 0;
  while (i < CURVE_N - 1 && c.S[i + 1] < s) i++;
  const k = THREE.MathUtils.clamp((s - c.S[i]) / Math.max(1e-6, c.S[i + 1] - c.S[i]), 0, 1);
  _ep.lerpVectors(c.P[i], c.P[i + 1], k);
  _ex.lerpVectors(c.X[i], c.X[i + 1], k);
  _ez.lerpVectors(c.Z[i], c.Z[i + 1], k);
}
function loftPart(part, c, sc) {
  const { mesh, range } = part;
  const { rings, prof, wr } = mesh.userData;
  const s0 = range[0] * sc, s1 = range[1] === null ? c.len : range[1] * sc;
  const pos = mesh.geometry.attributes.position.array;
  let o = 0;
  for (let i = 0; i <= rings; i++) {
    const u = i / rings;
    evalCurve(c, s0 + (s1 - s0) * u);
    const [a, b] = prof(u);
    for (let j = 0; j <= SEG; j++) {
      const th = (j / SEG) * Math.PI * 2;
      const k = (1 + (wr ? wr(u, th) : 0)) * sc;
      const ca = Math.cos(th) * a * k, sb = Math.sin(th) * b * k;
      pos[o++] = _ep.x + _ex.x * ca + _ez.x * sb;
      pos[o++] = _ep.y + _ex.y * ca + _ez.y * sb;
      pos[o++] = _ep.z + _ex.z * ca + _ez.z * sb;
    }
  }
  mesh.geometry.attributes.position.needsUpdate = true;
  mesh.geometry.computeVertexNormals();
}

export function createArms(scene) {
  const R = forearmMesh();
  const L = forearmMesh();
  scene.add(R, L);
  const curves = new Map([[R, makeCurve()], [L, makeCurve()]]);
  const w = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const ext = new THREE.Vector3();
  const BIAS = new THREE.Vector3(0.35, -0.55, 0.3);
  const n = new THREE.Vector3();
  const e = new THREE.Vector3();
  const t0 = new THREE.Vector3();
  const x0 = new THREE.Vector3();
  const sv = new THREE.Vector3();
  function set(arm, hand, elbow, follow) {
    if (!hand || !hand.visible || !hand.userData.bones) { arm.visible = false; return; }
    hand.userData.wrist.getWorldPosition(w);
    if (follow > 0) {
      // 刀检视/转刀时：前臂顺着手腕方向伸出去（略往右下），并且始终在手背这一侧，
      // 不会横穿手掌，也不会穿过在手前面转的刀
      hand.getWorldQuaternion(q);
      n.set(1, 0, 0).applyQuaternion(q);
      ext.set(0, 0, 1).applyQuaternion(q).add(BIAS).normalize();
      const d = ext.dot(n);
      if (d < 0.25) ext.addScaledVector(n, 0.25 - d).normalize();
      e.copy(ext).multiplyScalar(0.7).add(w);
      elbow = e.lerp(elbow, 1 - follow);
    }
    // 手腕骨骼的 +Z 是前臂方向，X 是手掌宽度方向（用矩阵算，左手的镜像也对）
    const bm = hand.userData.bones.get('wrist').matrixWorld;
    t0.set(0, 0, 1).transformDirection(bm);
    x0.set(1, 0, 0).transformDirection(bm);
    const sc = Math.abs(hand.getWorldScale(sv).x);
    const c = curves.get(arm);
    buildCurve(c, w, t0, x0, elbow, sc);
    for (const p of arm.userData.parts) loftPart(p, c, sc);
    arm.visible = true;
  }
  return function update(vm) {
    if (!vm || !vm.group.visible) { R.visible = L.visible = false; return; }
    vm.group.updateMatrixWorld(true);
    set(R, vm.handR, ELBOW_R, vm.armFollow || 0);
    set(L, vm.handL, ELBOW_L);
  };
}

// ---------- 刀 ----------
// 刀身、刀柄都是用二维轮廓（Shape）挤出 + 倒角做出来的，刃口用更亮的材质，看起来有开刃的感觉。
// “刀形空间”：+X 朝刀尖，+Y 朝刀背，Z 是厚度方向；刀根在 x=0，刀柄在 x<0。
const K = {
  bladeFace: new THREE.MeshStandardMaterial({ color: 0xb9c2cc, roughness: 0.28, metalness: 1 }),
  bladeEdge: new THREE.MeshStandardMaterial({ color: 0xf4f7fa, roughness: 0.12, metalness: 1 }),
  blackFace: new THREE.MeshStandardMaterial({ color: 0x202328, roughness: 0.45, metalness: 0.8 }),
  polymer: new THREE.MeshStandardMaterial({ color: 0x1c1f24, roughness: 0.75, metalness: 0.05 }),
  olive: new THREE.MeshStandardMaterial({ color: 0x4d5536, roughness: 0.85 }),
  blueAno: new THREE.MeshStandardMaterial({ color: 0x2f6fd6, roughness: 0.3, metalness: 0.9 }),
  darkSteel: new THREE.MeshStandardMaterial({ color: 0x5a6068, roughness: 0.35, metalness: 1 }),
  glove: new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.9 }),
  knuckle: new THREE.MeshStandardMaterial({ color: 0x23262c, roughness: 0.85 }),
  sleeve: new THREE.MeshStandardMaterial({ color: 0x2c3e5c, roughness: 0.95 }),
};

function extrude(shape, depth, mats, bevel = 0.0014) {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 18,
  });
  geo.translate(0, 0, -depth / 2);
  return new THREE.Mesh(geo, mats);
}

function sbox(parent, lx, ly, lz, x, y, z, mat) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(lx, ly, lz), mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

// 带指槽的刀柄轮廓
function gripShape(len, h, y0) {
  const g = new THREE.Shape();
  g.moveTo(0, y0);
  const n = 4;
  for (let i = 0; i < n; i++) {
    const xa = -(len * 0.8) * (i / n);
    const xb = -(len * 0.8) * ((i + 1) / n);
    g.quadraticCurveTo((xa + xb) / 2, y0 + 0.006, xb, y0);
  }
  g.lineTo(-len, y0 + 0.002);
  g.quadraticCurveTo(-len - 0.008, y0 + h / 2, -len, y0 + h - 0.002);
  g.lineTo(0, y0 + h);
  g.lineTo(0, y0);
  return g;
}

const KNIFE_BUILDERS = {
  // 正手刀：剑形刀尖的战术刀，刀刃朝下
  forward(ss) {
    const b = new THREE.Shape();
    b.moveTo(0, -0.004);
    b.lineTo(0.1, -0.006);
    b.quadraticCurveTo(0.168, -0.004, 0.188, 0.02);
    b.lineTo(0.152, 0.025);
    b.quadraticCurveTo(0.125, 0.031, 0.1, 0.031);
    b.lineTo(0, 0.031);
    b.lineTo(0, -0.004);
    ss.add(extrude(b, 0.0025, [K.bladeFace, K.bladeEdge]));
    const fuller = extrude(new THREE.Shape([new THREE.Vector2(0.01, 0.017), new THREE.Vector2(0.09, 0.017), new THREE.Vector2(0.09, 0.022), new THREE.Vector2(0.01, 0.022)]), 0.0032, K.darkSteel, 0.0004);
    ss.add(fuller); // 血槽
    sbox(ss, 0.008, 0.052, 0.026, -0.003, 0.013, 0, K.darkSteel); // 护手
    ss.add(extrude(gripShape(0.11, 0.03, -0.002), 0.022, K.polymer, 0.003));
    sbox(ss, 0.012, 0.03, 0.026, -0.118, 0.013, 0, K.darkSteel); // 柄尾
    return {};
  },
  // 反手刀：黑色涂层的 tanto 刀，刀刃露出银色开刃
  reverse(ss) {
    const b = new THREE.Shape();
    b.moveTo(0, -0.004);
    b.lineTo(0.15, -0.006);
    b.lineTo(0.19, 0.027);
    b.lineTo(0, 0.031);
    b.lineTo(0, -0.004);
    ss.add(extrude(b, 0.003, [K.blackFace, K.bladeEdge], 0.0016));
    sbox(ss, 0.006, 0.042, 0.024, -0.003, 0.013, 0, K.blackFace);
    const grip = extrude(gripShape(0.105, 0.029, -0.001), 0.021, K.olive, 0.003);
    ss.add(grip);
    // 缠绳纹路
    for (let i = 0; i < 7; i++) sbox(ss, 0.004, 0.031, 0.024, -0.012 - i * 0.013, 0.013, 0, K.polymer);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.003, 8, 18), K.blackFace);
    ring.position.set(-0.118, 0.013, 0);
    ss.add(ring);
    return {};
  },
  // 蝴蝶刀：安全柄（-Z 那片）一直握在手里；刀身和咬柄（+Z 那片）一起绕安全柄的销钉转，咬柄再绕自己的销钉转
  butterfly(ss) {
    const swing = new THREE.Group();
    swing.position.set(0, 0.003, 0); // 安全柄销钉
    ss.add(swing);
    const b = new THREE.Shape();
    b.moveTo(0, -0.002);
    b.lineTo(0.072, -0.004);
    b.quadraticCurveTo(0.103, -0.002, 0.118, 0.011);
    b.quadraticCurveTo(0.103, 0.024, 0.072, 0.026);
    b.lineTo(0, 0.024);
    b.lineTo(0, -0.002);
    const blade = extrude(b, 0.0024, [K.bladeFace, K.bladeEdge]);
    blade.position.y = -0.003;
    swing.add(blade);
    sbox(swing, 0.016, 0.03, 0.004, -0.004, 0.008, 0, K.darkSteel); // 刀根
    const handle = (side, mat) => {
      const pivot = new THREE.Group();
      const y0 = side > 0 ? -0.02 : -0.004;
      const h = new THREE.Shape();
      h.moveTo(0.006, y0);
      h.lineTo(-0.122, y0);
      h.quadraticCurveTo(-0.128, y0 + 0.012, -0.122, y0 + 0.024);
      h.lineTo(0.006, y0 + 0.024);
      h.quadraticCurveTo(0.012, y0 + 0.012, 0.006, y0);
      for (let i = 0; i < 3; i++) {
        const x0 = -0.022 - i * 0.033;
        const hole = new THREE.Path();
        hole.moveTo(x0, y0 + 0.008);
        hole.lineTo(x0 - 0.024, y0 + 0.008);
        hole.quadraticCurveTo(x0 - 0.028, y0 + 0.012, x0 - 0.024, y0 + 0.016);
        hole.lineTo(x0, y0 + 0.016);
        hole.quadraticCurveTo(x0 + 0.004, y0 + 0.012, x0, y0 + 0.008);
        h.holes.push(hole);
      }
      pivot.add(extrude(h, 0.006, mat, 0.0012));
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.016, 10), K.bladeEdge);
      pin.rotation.x = Math.PI / 2;
      pivot.add(pin);
      return pivot;
    };
    const bite = handle(1, K.blueAno);
    bite.position.set(0, 0.016, 0.0062); // 咬柄销钉（相对安全柄销钉）
    swing.add(bite);
    const safe = handle(-1, K.darkSteel);
    safe.position.set(0, 0.003, -0.0062);
    ss.add(safe);
    sbox(safe, 0.008, 0.008, 0.008, -0.122, 0.008, 0.004, K.bladeEdge); // 锁扣
    return { swing, bite };
  },
  // 爪刀：弧形刀刃 + 尾部指环；检视时绕指环旋转
  karambit(ss) {
    const spin = new THREE.Group();
    spin.position.set(-0.112, 0.004, 0); // 指环中心
    ss.add(spin);
    const at = (m, x, y) => { m.position.set(x + 0.112, y - 0.004, 0); spin.add(m); return m; };
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.0055, 10, 28), K.darkSteel);
    at(ring, -0.112, 0.004);
    const g = new THREE.Shape();
    g.moveTo(-0.095, -0.01);
    g.quadraticCurveTo(-0.05, -0.02, 0, -0.012);
    g.lineTo(0, 0.014);
    g.quadraticCurveTo(-0.05, 0.008, -0.095, 0.016);
    g.lineTo(-0.095, -0.01);
    at(extrude(g, 0.02, K.polymer, 0.0028), 0, 0);
    const b = new THREE.Shape();
    b.moveTo(0, 0.014);
    b.quadraticCurveTo(0.08, 0.016, 0.078, -0.064);
    b.quadraticCurveTo(0.05, -0.012, 0, -0.012);
    b.lineTo(0, 0.014);
    at(extrude(b, 0.0028, [K.bladeFace, K.bladeEdge]), 0, 0);
    for (const x of [-0.02, -0.075]) {
      const r = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.024, 8), K.bladeEdge);
      r.rotation.x = Math.PI / 2;
      at(r, x, 0.002);
    }
    return { spin };
  },
};

// ---------- 网上下载的刀模型（Poly Pizza） ----------
// rot：把模型转成“刀形空间”（+X 刀尖、+Y 刀背、Z 厚度）；len：整把刀的长度；handle：刀柄长度
// mats：按模型里的材质名换成我们的金属/塑料材质（原模型是纯色平涂，换了才有反光）
const EXT_KNIVES = {
  kabar: {
    url: 'assets/models/knife-kabar-pichuliru.glb', rot: [0, 0, -Math.PI / 2], len: 0.31, handle: 0.125,
    mats: { M_PCL_Flat_White: 'bladeFace', M_PCL_Flat_Black: 'polymer', M_PCL_Flat_Grey_Darker: 'darkSteel', 'M_PCL_Flat_Brown.Wine': 'leather' },
  },

};
K.leather = new THREE.MeshStandardMaterial({ color: 0x5a3324, roughness: 0.8 });

const gltfLoader = new GLTFLoader();
export const EXT_KNIFE_TYPES = Object.keys(EXT_KNIVES);

function loadExternalKnife(type, ss, vm) {
  const cfg = EXT_KNIVES[type];
  gltfLoader.load(cfg.url, (gltf) => {
    const model = gltf.scene;
    const junk = [];
    model.traverse((o) => {
      if (o.isLight || o.isCamera) junk.push(o);
      if (o.isMesh) {
        const key = cfg.mats[o.material && o.material.name];
        if (key && K[key]) o.material = K[key];
      }
    });
    for (const o of junk) o.removeFromParent();
    const holder = new THREE.Group();
    holder.rotation.set(...cfg.rot);
    holder.add(model);
    holder.updateMatrixWorld(true);
    // 缩放到目标长度，并把刀根放在 x=0、刀柄朝 -X
    let box = new THREE.Box3().setFromObject(holder);
    const size = box.getSize(new THREE.Vector3());
    holder.scale.multiplyScalar(cfg.len / size.x);
    holder.updateMatrixWorld(true);
    box = new THREE.Box3().setFromObject(holder);
    const c = box.getCenter(new THREE.Vector3());
    holder.position.set(-box.min.x - cfg.handle, 0.013 - c.y, -c.z);
    ss.add(holder);
    fitHandle(vm, ss);
  });
}

// 每种刀的握持姿势（mount 的旋转，'YXZ'）和腰间位置。手和刀一起转，前臂自动接到画面外
// flip：反手握（刀身从小指那头伸出来）
// 正手：blade 是刀尖方向，arm 是手腕到手肘的方向（都在武器局部空间），据此算出整只手的朝向
// 正手：刀尖朝上略往前、往左；手背朝右（看得到指关节和拇指，手指在刀柄另一侧绕过去），
// 手腕朝向手肘（右下后方）。刀尖前倾约 20°，手腕需要弯约 40°，前臂曲线会把这个弯画出来
const FWD = { blade: [-0.27, 0.91, -0.32], arm: [0.11, -0.43, 0.43], rest: [0.2, -0.21, -0.38] };
export const KNIFE_POSE = {
  forward: { ...FWD },
  reverse: { rot: [2.4, 0.4, 0], rest: [0.2, -0.08, -0.4], flip: true },
  butterfly: { ...FWD },
  karambit: { rot: [2.4, 0.4, 0], rest: [0.2, -0.08, -0.4], flip: true },
  kabar: { ...FWD },
};
const KNIFE_TILT = 0.5;
// 每把刀的握法微调：tilt 手掌斜多少（刀柄短的要小一点，不然食指根顶到护手、掌根顶到柄尾），
// shift 刀沿柄的方向挪多少（+ 往刀尖那头）。数值是用“手的顶点有多少落在刀里”的检测脚本搜出来的
const KNIFE_FIT = {
  forward: { tilt: 0.4, shift: 0.016 },
  reverse: { tilt: 0.4, shift: 0 },
  butterfly: { tilt: 0.15, shift: -0.008 },
  karambit: { tilt: 0.3, shift: -0.006 },
  kabar: { tilt: 0.4, shift: -0.006 },
};
const fitOf = (type) => KNIFE_FIT[type] || { tilt: KNIFE_TILT, shift: 0 };
function poseQuat(p, tilt = KNIFE_TILT) {
  const y = new THREE.Vector3(...p.blade).normalize();
  const e = new THREE.Vector3(...p.arm).normalize();
  // 手的手腕方向是 (0, -sin t, cos t)：z = (e + sin t·y) / cos t，再和 y 正交
  const z = e.addScaledVector(y, Math.sin(tilt));
  z.addScaledVector(y, -z.dot(y)).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  // mount 空间里：手背 = +X，拇指（刀尖）= -Z，手腕 = +Y
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, z, y.clone().negate()));
}

// 刀形空间里刀柄中心的位置（拳头握在这里）
const HANDLE_C = [-0.055, 0.013, 0];

// 量出刀柄（刀形空间 x 在 -0.085..-0.025 这一段）的实际中心，把它对准拳头的握持轴。
// 每把刀的刀柄粗细、弯曲都不一样（爪刀的柄是往下弯的），按固定的点对准会让刀柄穿进手指
const _hv = new THREE.Vector3();
const _hm = new THREE.Matrix4();
function centerHandle(ss) {
  ss.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(ss.matrixWorld).invert();
  let y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  ss.traverse((o) => {
    if (!o.isMesh) return;
    _hm.multiplyMatrices(inv, o.matrixWorld);
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      _hv.fromBufferAttribute(p, i).applyMatrix4(_hm);
      if (_hv.x < -0.085 || _hv.x > -0.025) continue;
      y0 = Math.min(y0, _hv.y); y1 = Math.max(y1, _hv.y);
      z0 = Math.min(z0, _hv.z); z1 = Math.max(z1, _hv.z);
    }
  });
  if (y0 > y1) return 0;
  const cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
  ss.position.y = -cy;
  ss.position.z = -cz;
  // 刀柄截面的外接圆半径：拳头按这个粗细握，手指才不会陷进刀柄
  let rad = 0;
  ss.traverse((o) => {
    if (!o.isMesh) return;
    _hm.multiplyMatrices(inv, o.matrixWorld);
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      _hv.fromBufferAttribute(p, i).applyMatrix4(_hm);
      if (_hv.x < -0.085 || _hv.x > -0.025) continue;
      rad = Math.max(rad, Math.hypot(_hv.y - cy, _hv.z - cz));
    }
  });
  return rad;
}
// 量刀柄、让手按刀柄的实际粗细重新握
function fitHandle(vm, ss) {
  const rad = centerHandle(ss);
  if (rad > 0) vm.handR.userData.setGrip(rad + 0.001);
}

// 转刀时：手张开、往刀身平面外侧挪一点（at：手在刀形平面里的位置），刀在平面里转，不会穿过手
// turns：检视转几圈（蝴蝶刀是开合几次）；draw：掏刀时转几圈
const SPIN = {
  forward: { at: [0, 0], turns: 2, draw: 1 },
  reverse: { at: [0, 0], turns: 2, draw: 1 },
  kabar: { at: [0, 0], turns: 2, draw: 1 },
  karambit: { at: [0.03, 0.026], turns: 3, draw: 2 },
  butterfly: { at: [-0.02, 0], turns: 2, draw: 1 },
};
const HAND_OUT = 0.021; // 张开的手离刀身平面多远

// 检视时的展示姿势：刀身平面正对镜头，手在刀后面，刀尖朝左上
function showcaseQuat(flipped) {
  const z = new THREE.Vector3(0.25, -0.1, -1).normalize();
  const x = new THREE.Vector3(...(flipped ? [0.55, -0.8, 0] : [-0.55, 0.8, 0]));
  x.addScaledVector(z, -x.dot(z)).normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  const qB = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  return qB.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2));
}

export function poseKnife(vm) {
  const p = KNIFE_POSE[vm.type];
  if (p.blade) vm.mount.quaternion.copy(poseQuat(p, fitOf(vm.type).tilt));
  else vm.mount.rotation.set(...p.rot, 'YXZ');
  vm.qPose = vm.mount.quaternion.clone();
  vm.qShow = showcaseQuat(!!p.flip);
  vm.rest.set(...p.rest);
}

// u：转了几圈（可以是小数）；open：手张开程度 0..1
export function spinKnife(vm, u, open) {
  const a = u * Math.PI * 2;
  if (vm.swing) {
    // 蝴蝶刀：刀身绕安全柄转一圈，咬柄相对刀身再转一圈（看起来甩得很快）
    vm.swing.rotation.z = a;
    vm.bite.rotation.z = a;
  } else if (vm.spin) {
    vm.spin.rotation.z = -a; // 爪刀：绕指环转
  } else {
    vm.knife.rotation.x = -a; // 其他刀：绕刀柄中心在刀身平面里转
  }
  const at = SPIN[vm.type].at;
  const h = vm.handR;
  h.position.set(at[0] * open, at[1] * open, HAND_OUT * open);
  h.userData.setCurl(1 - open);
}

export function buildKnife(type) {
  const group = new THREE.Group();
  group.scale.setScalar(1.2);
  // mount：握持姿势（以拳头为中心转）；twirl：检视时刀在手里转；flip：反手握
  const mount = new THREE.Group();
  group.add(mount);
  const twirl = new THREE.Group();
  mount.add(twirl);
  const orient = new THREE.Group();
  orient.rotation.y = Math.PI / 2; // 刀形空间 +X（刀尖）转到 -Z（前方）
  twirl.add(orient);
  const flip = new THREE.Group();
  if (KNIFE_POSE[type].flip) flip.rotation.y = Math.PI;
  orient.add(flip);
  const ss = new THREE.Group();
  ss.position.set(-HANDLE_C[0] - fitOf(type).shift, -HANDLE_C[1], 0); // 让刀柄中心落在原点（手心）
  flip.add(ss);
  // 手不跟着检视转，单独挂在 mount 上
  const handOrient = new THREE.Group();
  handOrient.rotation.y = Math.PI / 2;
  mount.add(handOrient);
  const fist = buildHand(0.015, { tilt: fitOf(type).tilt, wrap: true });
  placeFist(fist, [0, 0, 0], [1, 0, 0], [0, 1, 0]);
  handOrient.add(fist);
  const vm = { id: 'knife', type, kind: 'knife', group, mount, knife: twirl, handR: fist, rest: new THREE.Vector3(), spinTurns: SPIN[type].draw };
  poseKnife(vm);
  if (EXT_KNIVES[type]) loadExternalKnife(type, ss, vm);
  else { Object.assign(vm, KNIFE_BUILDERS[type](ss)); fitHandle(vm, ss); }
  return vm;
}

// ---------- 动画 ----------
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

// 检视动画：t 从 0 到 1。直接改模型的 position/rotation 偏移（在默认姿态基础上）
export const INSPECT_MS = { gun: 2600, forward: 2600, reverse: 2600, butterfly: 3200, karambit: 3000, kabar: 2600 };

export function applyInspect(vm, t, pos, rot) {
  const a = Math.sin(Math.PI * Math.min(1, t * 1.1)); // 进出过渡
  if (vm.kind === 'gun') {
    // 先翻到侧面看枪身，再抬起来看上面
    const p1 = ease(Math.min(1, t / 0.55));
    const p2 = ease(Math.max(0, (t - 0.45) / 0.55));
    rot.y += a * (0.95 * (1 - p2) + 0.3 * p2);
    rot.z += a * (0.45 * (1 - p2) - 0.25 * p2);
    rot.x += a * 0.55 * p2 * (1 - p1 * 0.3);
    pos.x -= a * 0.06;
    pos.y += a * 0.03;
    return;
  }
  pos.x -= a * 0.06;
  pos.y += a * 0.06;
  pos.z -= a * 0.03;
  // 转到展示角度 -> 张开手转刀 -> 握回去
  const show = smooth(Math.min(1, t / 0.15)) * (1 - smooth(Math.max(0, (t - 0.82) / 0.18)));
  vm.mount.quaternion.slerpQuaternions(vm.qPose, vm.qShow, show);
  vm.armFollow = show;
  const open = smooth(Math.min(1, Math.max(0, (t - 0.1) / 0.08))) * (1 - smooth(Math.min(1, Math.max(0, (t - 0.74) / 0.08))));
  const k = Math.min(1, Math.max(0, (t - 0.16) / 0.58));
  spinKnife(vm, SPIN[vm.type].turns * smooth(k), open);
  rot.z += a * 0.15 * Math.sin(Math.PI * 2 * k);
}

// 掏刀时的转刀：k 0..1
export function applyKnifeDraw(vm, k, pos, rot) {
  const open = smooth(Math.min(1, k / 0.12)) * (1 - smooth(Math.min(1, Math.max(0, (k - 0.8) / 0.2))));
  spinKnife(vm, vm.spinTurns * smooth(Math.min(1, Math.max(0, (k - 0.06) / 0.78))), open);
  vm.armFollow = open;
  const lift = Math.sin(Math.PI * k);
  pos.x -= lift * (vm.spin ? 0.08 : 0.04); // 爪刀绕指环转，半径大，往中间挪一点
  pos.y += lift * 0.03;
  rot.z += lift * 0.25;
}

export function resetInspect(vm) {
  if (vm.kind !== 'knife') return;
  vm.knife.rotation.set(0, 0, 0);
  if (vm.spin) vm.spin.rotation.set(0, 0, 0);
  if (vm.swing) { vm.swing.rotation.set(0, 0, 0); vm.bite.rotation.set(0, 0, 0); }
  if (vm.qPose) vm.mount.quaternion.copy(vm.qPose);
  vm.handR.position.set(0, 0, 0);
  vm.handR.userData.setCurl(1);
  vm.armFollow = 0;
}

// ---------- 关键帧工具 ----------
const smooth = (t) => t * t * (3 - 2 * t);
// frames: [[t, ...values]]，按时间平滑插值
function keyframes(frames, t) {
  if (t <= frames[0][0]) return frames[0].slice(1);
  for (let i = 1; i < frames.length; i++) {
    const b = frames[i];
    if (t <= b[0]) {
      const a = frames[i - 1];
      const k = smooth((t - a[0]) / (b[0] - a[0]));
      return a.slice(1).map((v, j) => v + (b[j + 1] - v) * k);
    }
  }
  return frames[frames.length - 1].slice(1);
}

// 刀攻击动画：t 0..1。light：从右上斜劈到左下（alt=true 时反手从左往右划回来）；heavy：后拉蓄力再前刺
//                    t     x      y      z     rx     ry     rz
const SLASH = [[0, 0, 0, 0, 0, 0, 0],
  [0.18, 0.05, 0.07, 0.03, 0.35, -0.35, -0.5],
  [0.42, -0.26, -0.08, -0.06, -0.45, 0.9, 0.8],
  [0.55, -0.3, -0.1, -0.04, -0.5, 1.0, 0.9],
  [1, 0, 0, 0, 0, 0, 0]];
const BACKHAND = [[0, 0, 0, 0, 0, 0, 0],
  [0.2, -0.24, 0.02, -0.02, 0.2, 0.9, 0.9],
  [0.45, 0.08, -0.05, -0.05, -0.25, -0.5, -0.4],
  [0.58, 0.1, -0.06, -0.03, -0.3, -0.55, -0.45],
  [1, 0, 0, 0, 0, 0, 0]];
const STAB = [[0, 0, 0, 0, 0, 0, 0],
  [0.3, 0.04, 0.05, 0.1, 0.35, -0.15, -0.2],
  [0.42, -0.1, 0.02, -0.28, -0.2, 0.25, 0.1],
  [0.6, -0.1, 0.02, -0.26, -0.2, 0.25, 0.1],
  [1, 0, 0, 0, 0, 0, 0]];
// 爪刀重击：先往下后方拉，再往上、往前勾（钩尖朝上带头），像从下往上撩
const HOOK = [[0, 0, 0, 0, 0, 0, 0],
  [0.3, 0.02, -0.1, 0.07, -0.45, -0.05, 0],
  [0.45, -0.03, 0.13, -0.22, 0.6, 0.08, 0.05],
  [0.6, -0.03, 0.14, -0.22, 0.65, 0.08, 0.05],
  [1, 0, 0, 0, 0, 0, 0]];
export function applyMelee(heavy, t, pos, rot, alt = false, type = '') {
  const frames = heavy ? (type === 'karambit' ? HOOK : STAB) : alt ? BACKHAND : SLASH;
  const [x, y, z, rx, ry, rz] = keyframes(frames, t);
  pos.x += x; pos.y += y; pos.z += z;
  rot.x += rx; rot.y += ry; rot.z += rz;
}

// 切枪：k 0..1，lowering=true 表示旧武器往下收，否则新武器从下面抬上来（带一点转动）
export function applyDraw(vm, k, lowering, pos, rot) {
  const d = lowering ? smooth(k) : 1 - smooth(k);
  pos.y -= d * 0.28;
  pos.x += d * 0.05;
  rot.x -= d * 1.0;
  rot.z += d * (lowering ? -0.3 : 0.5);
}

// 换弹：返回 { tilt, hand(枪局部坐标的左手位置), mag(弹匣偏移), magVisible }
const _h = new THREE.Vector3();
const _o = new THREE.Vector3();
export function reloadPose(vm, t) {
  const out = { tilt: 0, hand: null, mag: null, drum: 0, shell: false };
  out.tilt = t < 0.12 ? smooth(t / 0.12) : t > 0.86 ? 1 - smooth((t - 0.86) / 0.14) : 1;
  const F = vm.fore;
  if (vm.shells) {
    // 霰弹枪：左手一颗一颗往装弹口塞
    const port = [0, -0.06, 0.02];
    const n = 3;
    if (t > 0.1 && t < 0.9) {
      const u = ((t - 0.1) / 0.8) * n;
      const k = u % 1;
      const p = keyframes([[0, 0, -0.32, 0.12], [0.45, port[1] - 0.02, port[2] + 0.02, 0], [0.75, port[1], port[2] - 0.05, 0], [1, 0, -0.32, 0.12]], k);
      _h.set(0, p[0], p[1]);
      out.hand = _h;
      out.shell = k < 0.7;
    } else {
      const k = t <= 0.1 ? t / 0.1 : (1 - t) / 0.1;
      _h.set(F.x, F.y - 0.3 * smooth(k), F.z + (0.3) * smooth(k));
      out.hand = _h;
    }
    return out;
  }
  const M0 = vm.magRest || vm.drumRest || F;
  // 抓弹匣底部 -> 往下拔出画面 -> 拿新弹匣上来 -> 插进去拍一下 -> 回到护木
  const bottom = vm.mag ? M0.y - 0.06 : M0.y - 0.03;
  const frames = [
    [0.0, F.x, F.y, F.z],
    [0.16, M0.x - 0.01, bottom, M0.z + 0.01],
    [0.32, M0.x - 0.05, bottom - 0.4, M0.z + 0.12],
    [0.5, M0.x - 0.05, bottom - 0.4, M0.z + 0.12],
    [0.66, M0.x - 0.005, bottom - 0.05, M0.z + 0.01],
    [0.74, M0.x, bottom, M0.z],
    [0.78, M0.x, bottom + 0.012, M0.z],
    [0.9, F.x, F.y, F.z],
    [1.0, F.x, F.y, F.z],
  ];
  const [hx, hy, hz] = keyframes(frames, t);
  out.hand = _h.set(hx, hy, hz);
  if (vm.mag && t > 0.16 && t < 0.74) {
    // 弹匣跟着手走
    out.mag = _o.set(hx - (M0.x - 0.01), hy - bottom, hz - (M0.z + 0.01));
  }
  if (vm.drum) out.drum = t > 0.12 && t < 0.8 ? 1 : 0;
  return out;
}

// 第一人称换弹：整枪侧过来，左手去拔弹匣
export function applyReload(vm, t, pos, rot) {
  const r = reloadPose(vm, t);
  rot.z += r.tilt * (vm.pistol ? 0.25 : 0.5);
  rot.x += r.tilt * (vm.pistol ? 0.35 : 0.12);
  rot.y += r.tilt * 0.15;
  pos.y += r.tilt * 0.03;
  pos.x -= r.tilt * 0.04;
  setReloadParts(vm, r);
}

export function setReloadParts(vm, r) {
  if (vm.handL) {
    if (r && r.hand) vm.handL.position.copy(r.hand);
    else vm.handL.position.copy(vm.handLRest);
  }
  if (vm.mag) {
    vm.mag.position.copy(vm.magRest);
    if (r && r.mag) vm.mag.position.add(r.mag);
  }
  if (vm.drum) {
    vm.drum.position.copy(vm.drumRest);
    if (r && r.drum) vm.drum.position.x -= 0.04 * r.drum;
  }
  if (vm.shell) {
    vm.shell.visible = !!(r && r.shell && vm.handL);
    if (vm.shell.visible) vm.shell.position.copy(vm.handL.position).add(_o.set(0, 0.02, -0.02));
  }
}

// 开枪后的动作：霰弹枪拉护木（左手跟着），狙击枪拉栓。since：距离上次开枪多少毫秒
export function applyAction(vm, since) {
  if (vm.pump) {
    const u = (since - 90) / 420;
    const off = u > 0 && u < 1 ? Math.sin(Math.PI * u) * 0.09 : 0;
    vm.pump.position.z = vm.pumpRest.z + off;
    if (vm.handL) vm.handL.position.z += off;
  }
  if (vm.bolt) {
    const u = (since - 150) / 700;
    const off = u > 0 && u < 1 ? Math.sin(Math.PI * u) : 0;
    vm.bolt.position.z = vm.boltRest.z + off * 0.07;
    vm.bolt.position.y = vm.boltRest.y + off * 0.02;
    return off;
  }
  return 0;
}
