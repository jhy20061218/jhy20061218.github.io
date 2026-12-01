// 第一人称武器模型 + 检视/攻击动画。全部用简单几何体拼出来（不需要模型文件）。
// 约定：模型局部坐标 -Z 朝前，原点大致在握把处。
import * as THREE from './vendor/three.module.min.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';

const M = {
  dark: new THREE.MeshStandardMaterial({ color: 0x262a31, roughness: 0.5, metalness: 0.4 }),
  black: new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.45, metalness: 0.5 }),
  steel: new THREE.MeshStandardMaterial({ color: 0xc9d0d8, roughness: 0.22, metalness: 0.9 }),
  wood: new THREE.MeshStandardMaterial({ color: 0x8a5a32, roughness: 0.7 }),
  yellow: new THREE.MeshStandardMaterial({ color: 0xffd23f, roughness: 0.6 }),
  blue: new THREE.MeshStandardMaterial({ color: 0x3fa9f5, roughness: 0.6 }),
  green: new THREE.MeshStandardMaterial({ color: 0x5c7a45, roughness: 0.8 }),
  glove: new THREE.MeshStandardMaterial({ color: 0x2f3440, roughness: 0.9 }),
  red: new THREE.MeshBasicMaterial({ color: 0xff2a2a }),
};

function box(parent, w, h, d, x, y, z, mat = M.dark) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

function cyl(parent, r, len, x, y, z, mat = M.black, seg = 14) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat);
  m.rotation.x = Math.PI / 2; // 沿 Z 轴
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

function ironSight(g, y, rearZ, frontZ) {
  box(g, 0.008, 0.02, 0.01, -0.012, y, rearZ);
  box(g, 0.008, 0.02, 0.01, 0.012, y, rearZ);
  box(g, 0.006, 0.022, 0.01, 0, y, frontZ);
}

function muzzleFlash() {
  const f = new THREE.Mesh(
    new THREE.PlaneGeometry(0.16, 0.16),
    new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  f.visible = false;
  return f;
}

// 每把枪：{ group, flash, sight(瞄具中心), rest(腰射位置), kind:'gun' }
const GUN_BUILDERS = {
  rifle(g) {
    box(g, 0.07, 0.09, 0.42, 0, 0, 0);
    box(g, 0.035, 0.035, 0.22, 0, 0.015, -0.3);
    box(g, 0.06, 0.12, 0.05, 0, -0.09, 0.08);
    box(g, 0.05, 0.1, 0.06, 0, -0.08, -0.08, M.yellow);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.004, 8, 24), M.black);
    ring.position.set(0, 0.083, -0.06);
    g.add(ring);
    box(g, 0.03, 0.02, 0.04, 0, 0.055, -0.06, M.black);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.0022, 12), M.red);
    dot.position.set(0, 0.083, -0.062);
    g.add(dot);
    return { sight: [0, 0.083, -0.06], muzzle: [0, 0.015, -0.42] };
  },
  smg(g) {
    box(g, 0.065, 0.085, 0.3, 0, 0, -0.02);
    box(g, 0.03, 0.03, 0.12, 0, 0.01, -0.22);
    box(g, 0.05, 0.11, 0.045, 0, -0.08, 0.06);
    box(g, 0.035, 0.17, 0.045, 0, -0.11, -0.09, M.blue);
    box(g, 0.04, 0.05, 0.16, 0, -0.01, 0.2, M.black);
    ironSight(g, 0.052, 0.08, -0.15);
    return { sight: [0, 0.055, -0.03], muzzle: [0, 0.01, -0.29] };
  },
  shotgun(g) {
    box(g, 0.07, 0.07, 0.4, 0, -0.01, -0.02);
    cyl(g, 0.02, 0.38, 0, 0.008, -0.4);
    box(g, 0.06, 0.05, 0.15, 0, -0.045, -0.3, M.wood);
    box(g, 0.06, 0.1, 0.22, 0, -0.055, 0.27, M.wood);
    box(g, 0.05, 0.1, 0.045, 0, -0.08, 0.1);
    // 高位鬼环照门 + 准星柱：瞄具抬高，开镜时枪身在画面下方，不挡视线
    box(g, 0.01, 0.04, 0.02, 0, 0.042, -0.02, M.black);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.0025, 8, 20), M.black);
    ring.position.set(0, 0.072, -0.02);
    g.add(ring);
    box(g, 0.006, 0.05, 0.01, 0, 0.045, -0.57, M.black);
    box(g, 0.007, 0.007, 0.008, 0, 0.072, -0.57, M.yellow);
    return { sight: [0, 0.072, -0.02], muzzle: [0, 0.008, -0.6], adsZ: 0.5 };
  },
  sniper(g) {
    box(g, 0.07, 0.085, 0.5, 0, 0, 0);
    cyl(g, 0.017, 0.5, 0, 0.015, -0.48);
    cyl(g, 0.026, 0.26, 0, 0.085, -0.06, M.black);
    cyl(g, 0.032, 0.05, 0, 0.085, -0.2, M.black);
    box(g, 0.015, 0.03, 0.02, 0, 0.055, -0.1, M.black);
    box(g, 0.015, 0.03, 0.02, 0, 0.055, 0.02, M.black);
    box(g, 0.05, 0.11, 0.045, 0, -0.08, 0.1);
    box(g, 0.06, 0.11, 0.2, 0, -0.03, 0.32, M.green);
    box(g, 0.04, 0.012, 0.012, 0.05, 0.02, 0.06, M.steel); // 拉栓
    return { sight: [0, 0.085, -0.06], muzzle: [0, 0.015, -0.74] };
  },
  lmg(g) {
    box(g, 0.09, 0.1, 0.48, 0, -0.015, 0);
    cyl(g, 0.022, 0.32, 0, 0.005, -0.4);
    box(g, 0.1, 0.11, 0.13, 0, -0.12, -0.05, M.green);
    box(g, 0.025, 0.012, 0.3, 0, 0.041, -0.02, M.black); // 顶部导轨（原来的提把会挡住视线，去掉了）
    box(g, 0.012, 0.03, 0.1, 0.05, 0.0, -0.08, M.black); // 侧面提把，放到右边
    box(g, 0.06, 0.12, 0.05, 0, -0.1, 0.12);
    box(g, 0.07, 0.1, 0.2, 0, -0.03, 0.32, M.black);
    // 高位觇孔照门 + 准星柱
    box(g, 0.012, 0.04, 0.02, 0, 0.065, 0.1, M.black);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.003, 8, 20), M.black);
    ring.position.set(0, 0.095, 0.1);
    g.add(ring);
    box(g, 0.006, 0.05, 0.01, 0, 0.07, -0.35, M.black);
    return { sight: [0, 0.095, 0.1], muzzle: [0, 0.005, -0.57], adsZ: 0.42 };
  },
  pistol(g) {
    box(g, 0.042, 0.05, 0.2, 0, 0, -0.05);
    const grip = box(g, 0.04, 0.11, 0.05, 0, -0.075, 0.03);
    grip.rotation.x = 0.2;
    box(g, 0.006, 0.012, 0.006, 0, 0.031, -0.14);
    box(g, 0.006, 0.012, 0.006, -0.01, 0.031, 0.04);
    box(g, 0.006, 0.012, 0.006, 0.01, 0.031, 0.04);
    return { sight: [0, 0.033, -0.04], muzzle: [0, 0.005, -0.16], rest: [0.17, -0.17, -0.38] };
  },
  revolver(g) {
    cyl(g, 0.016, 0.18, 0, 0.012, -0.16, M.steel);
    cyl(g, 0.034, 0.06, 0, -0.002, -0.04, M.steel, 6);
    box(g, 0.035, 0.05, 0.1, 0, 0.005, 0.0, M.steel);
    const grip = box(g, 0.038, 0.11, 0.05, 0, -0.07, 0.05, M.wood);
    grip.rotation.x = 0.3;
    box(g, 0.006, 0.014, 0.008, 0, 0.034, -0.24, M.black);
    return { sight: [0, 0.036, -0.04], muzzle: [0, 0.012, -0.26], rest: [0.17, -0.17, -0.38] };
  },
};

export function buildGun(id) {
  const group = new THREE.Group();
  const spec = GUN_BUILDERS[id](group);
  const flash = muzzleFlash();
  flash.position.set(...spec.muzzle);
  group.add(flash);
  const sight = new THREE.Vector3(...spec.sight);
  // 开镜时把瞄具中心放到镜头正前方 adsZ 米处（长枪放远一点，枪身才不会挡住画面）
  const ads = new THREE.Vector3(0, -sight.y, -(spec.adsZ || 0.36) - sight.z);
  const rest = new THREE.Vector3(...(spec.rest || [0.2, -0.2, -0.45]));
  return { id, kind: 'gun', group, flash, ads, rest, muzzle: new THREE.Vector3(...spec.muzzle) };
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
  // 蝴蝶刀：两片镂空把手分别绕刀根两颗销钉翻转，合起来把刀身夹在中间
  butterfly(ss) {
    const b = new THREE.Shape();
    b.moveTo(0, -0.002);
    b.lineTo(0.072, -0.004);
    b.quadraticCurveTo(0.103, -0.002, 0.118, 0.011);
    b.quadraticCurveTo(0.103, 0.024, 0.072, 0.026);
    b.lineTo(0, 0.024);
    b.lineTo(0, -0.002);
    ss.add(extrude(b, 0.0024, [K.bladeFace, K.bladeEdge]));
    sbox(ss, 0.016, 0.03, 0.004, -0.004, 0.011, 0, K.darkSteel); // 刀根
    const handles = [];
    for (const [side, py, dir, mat] of [[1, 0.019, -1, K.blueAno], [-1, 0.003, 1, K.darkSteel]]) {
      const pivot = new THREE.Group();
      pivot.position.set(0, py, side * 0.0062);
      pivot.userData.dir = dir;
      ss.add(pivot);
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
      handles.push(pivot);
    }
    sbox(ss, 0.008, 0.008, 0.014, -0.122, 0.011, 0, K.bladeEdge); // 锁扣
    return { handles };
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

// 手套 + 袖子，握住刀柄（刀柄中心在 group 局部坐标 (0, 0.012, 0.055)）
function buildHand(group) {
  const fist = new THREE.Mesh(new THREE.CapsuleGeometry(0.034, 0.05, 6, 12), K.glove);
  fist.rotation.x = Math.PI / 2;
  fist.scale.set(0.95, 1, 1.1);
  fist.position.set(0.012, 0.004, 0.055);
  group.add(fist);
  for (let i = 0; i < 4; i++) {
    const kn = new THREE.Mesh(new THREE.SphereGeometry(0.0125, 10, 8), K.knuckle);
    kn.position.set(-0.024, 0.016 - i * 0.002, 0.03 + i * 0.018);
    group.add(kn);
  }
  const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.03, 4, 8), K.glove);
  thumb.rotation.set(Math.PI / 2, 0, 0.5);
  thumb.position.set(-0.012, 0.034, 0.045);
  group.add(thumb);
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.05, 0.42, 14), K.sleeve);
  sleeve.rotation.set(Math.PI / 2 - 0.35, 0, -0.25);
  sleeve.position.set(0.07, -0.07, 0.27);
  group.add(sleeve);
}

// ---------- 网上下载的刀模型（Poly Pizza） ----------
// rot：把模型转成“刀形空间”（+X 刀尖、+Y 刀背、Z 厚度）；len：整把刀的长度；handle：刀柄长度
// mats：按模型里的材质名换成我们的金属/塑料材质（原模型是纯色平涂，换了才有反光）
const EXT_KNIVES = {
  kabar: {
    url: 'assets/models/knife-kabar-pichuliru.glb', rot: [0, 0, -Math.PI / 2], len: 0.31, handle: 0.125,
    mats: { M_PCL_Flat_White: 'bladeFace', M_PCL_Flat_Black: 'polymer', M_PCL_Flat_Grey_Darker: 'darkSteel', 'M_PCL_Flat_Brown.Wine': 'leather' },
  },
  butterfly2: {
    url: 'assets/models/knife-butterfly-ginsta.glb', rot: [0, 0, 0], len: 0.24, handle: 0.125,
    mats: { 'Material.001': 'purpleAno', Screw: 'darkSteel' }, blade: 'bladeFace', handles: ['Left Handle', 'Right Handle'],
  },
};
K.leather = new THREE.MeshStandardMaterial({ color: 0x5a3324, roughness: 0.8 });
K.purpleAno = new THREE.MeshStandardMaterial({ color: 0x8a3fd0, roughness: 0.3, metalness: 0.85 });

const gltfLoader = new GLTFLoader();
export const EXT_KNIFE_TYPES = Object.keys(EXT_KNIVES);

// obj 在 space 坐标系下的包围盒
function boxIn(obj, space) {
  space.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(space.matrixWorld).invert();
  const box = new THREE.Box3();
  obj.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry.computeBoundingBox();
    const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    box.union(o.geometry.boundingBox.clone().applyMatrix4(m));
  });
  return box;
}

function loadExternalKnife(type, ss, vm) {
  const cfg = EXT_KNIVES[type];
  gltfLoader.load(cfg.url, (gltf) => {
    const model = gltf.scene;
    const junk = [];
    model.traverse((o) => {
      if (o.isLight || o.isCamera) junk.push(o);
      if (o.isMesh) {
        const isBlade = cfg.blade && /blade/i.test(o.name);
        const key = isBlade ? cfg.blade : cfg.mats[o.material && o.material.name];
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
    ss.updateMatrixWorld(true);
    // 蝴蝶刀：在每片把手靠刀根的一端放一个转轴，检视时可以翻转
    if (cfg.handles) {
      const handles = [];
      cfg.handles.forEach((name, i) => {
        const h = model.getObjectByName(name);
        if (!h) return;
        const hb = boxIn(h, ss);
        const pivot = new THREE.Group();
        pivot.position.set(hb.max.x - 0.006, (hb.min.y + hb.max.y) / 2, (hb.min.z + hb.max.z) / 2);
        pivot.userData.dir = i === 0 ? -1 : 1;
        ss.add(pivot);
        ss.updateMatrixWorld(true);
        pivot.attach(h);
        handles.push(pivot);
      });
      vm.handles = handles;
    }
  });
}

// 每种刀的握持姿势（mount 的旋转）和腰间位置，让刀身露在画面里
const KNIFE_POSE = {
  forward: { rot: [0.2, -0.3, 0.95], rest: [0.23, -0.165, -0.36] },
  reverse: { rot: [-0.55, -0.35, 0.75], rest: [0.2, -0.05, -0.42] },
  butterfly: { rot: [0.2, -0.3, 0.95], rest: [0.23, -0.165, -0.36] },
  karambit: { rot: [0.6, -0.15, 0.6], rest: [0.17, -0.13, -0.36] },
  kabar: { rot: [0.2, -0.3, 0.95], rest: [0.23, -0.165, -0.36] },
  butterfly2: { rot: [0.2, -0.3, 0.95], rest: [0.23, -0.165, -0.36] },
};

export function buildKnife(type) {
  const group = new THREE.Group();
  group.scale.setScalar(1.3);
  buildHand(group);
  // mount：握持姿势（反手刀在这里转向下）；twirl：检视时转动；orient：把刀形空间的 +X 转到 -Z
  const mount = new THREE.Group();
  mount.position.set(0, 0.012, 0.055);
  mount.rotation.set(...KNIFE_POSE[type].rot, 'YXZ');
  group.add(mount);
  const twirl = new THREE.Group();
  mount.add(twirl);
  const orient = new THREE.Group();
  orient.rotation.y = Math.PI / 2;
  twirl.add(orient);
  const ss = new THREE.Group();
  ss.position.set(0.055, -0.012, 0); // 让刀柄中心落在手心
  orient.add(ss);
  const vm = { id: 'knife', type, kind: 'knife', group, knife: twirl, rest: new THREE.Vector3(...KNIFE_POSE[type].rest) };
  if (EXT_KNIVES[type]) loadExternalKnife(type, ss, vm);
  else Object.assign(vm, KNIFE_BUILDERS[type](ss));
  return vm;
}

// ---------- 动画 ----------
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

// 检视动画：t 从 0 到 1。直接改模型的 position/rotation 偏移（在默认姿态基础上）
export const INSPECT_MS = { gun: 2600, forward: 2400, reverse: 2400, butterfly: 3000, karambit: 2600, kabar: 2400, butterfly2: 3000 };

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
  pos.x -= a * 0.07;
  pos.y += a * 0.05;
  switch ({ kabar: 'forward', butterfly2: 'butterfly' }[vm.type] || vm.type) {
    case 'forward':
      // 刀在手里转一圈，然后翻面看刀刃
      vm.knife.rotation.x = ease(Math.min(1, t / 0.45)) * Math.PI * 2;
      rot.z += a * Math.sin(Math.PI * Math.max(0, (t - 0.45) / 0.55)) * 1.2;
      rot.y += a * 0.4;
      break;
    case 'reverse':
      // 反手 → 抛起翻成正手看一眼 → 再翻回反手
      vm.knife.rotation.x = Math.sin(Math.PI * t) * -2.1;
      rot.z += a * 0.6 * Math.sin(Math.PI * 2 * t);
      rot.y += a * 0.5;
      break;
    case 'butterfly': {
      if (!vm.handles) break;
      // 把手开合三次，整体跟着甩
      const flips = 3;
      const ph = (t * flips) % 1;
      const open = Math.sin(Math.PI * ph);
      for (const h of vm.handles) h.rotation.z = h.userData.dir * open * Math.PI;
      vm.knife.rotation.z = a * Math.sin(Math.PI * 2 * t * flips) * 0.8;
      rot.y += a * 0.5;
      break;
    }
    case 'karambit':
      // 绕指环转两圈（转的时候把手往前推，避免刀柄怼到镜头上）
      pos.z -= a * 0.16;
      pos.x -= a * 0.04;
      vm.spin.rotation.z = -ease(Math.min(1, t / 0.8)) * Math.PI * 4;
      rot.y += a * 0.5;
      rot.z += a * 0.3;
      break;
  }
}

export function resetInspect(vm) {
  if (vm.kind !== 'knife') return;
  vm.knife.rotation.set(0, 0, 0);
  if (vm.handles) for (const h of vm.handles) h.rotation.set(0, 0, 0);
  if (vm.spin) vm.spin.rotation.set(0, 0, 0);
}

// 刀攻击动画：light 横划，heavy 前刺。t 0..1
export function applyMelee(heavy, t, pos, rot) {
  if (heavy) {
    const thrust = t < 0.3 ? ease(t / 0.3) : 1 - ease((t - 0.3) / 0.7);
    pos.z -= thrust * 0.22;
    pos.x -= thrust * 0.1;
    rot.x -= thrust * 0.5;
    return;
  }
  const sw = t < 0.45 ? ease(t / 0.45) : 1 - ease((t - 0.45) / 0.55);
  pos.x -= sw * 0.22;
  pos.y += sw * 0.03;
  rot.z += sw * 1.1;
  rot.y += sw * 0.9;
}
