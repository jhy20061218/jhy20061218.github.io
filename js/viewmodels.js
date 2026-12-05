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
// grip：右手握把位置；fore：左手托枪位置；mag：弹匣（换弹时会被拔下来）；pump/bolt：泵动护木 / 枪栓
const GUN_BUILDERS = {
  rifle(g) {
    box(g, 0.07, 0.09, 0.42, 0, 0, 0);
    box(g, 0.035, 0.035, 0.22, 0, 0.015, -0.3);
    box(g, 0.06, 0.12, 0.05, 0, -0.09, 0.08);
    const mag = box(g, 0.05, 0.1, 0.06, 0, -0.08, -0.08, M.yellow);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.004, 8, 24), M.black);
    ring.position.set(0, 0.083, -0.06);
    g.add(ring);
    box(g, 0.03, 0.02, 0.04, 0, 0.055, -0.06, M.black);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.0022, 12), M.red);
    dot.position.set(0, 0.083, -0.062);
    g.add(dot);
    return { sight: [0, 0.083, -0.06], muzzle: [0, 0.015, -0.42], grip: [0, -0.085, 0.085], fore: [0, -0.03, -0.25], mag };
  },
  smg(g) {
    box(g, 0.065, 0.085, 0.3, 0, 0, -0.02);
    box(g, 0.03, 0.03, 0.12, 0, 0.01, -0.22);
    box(g, 0.05, 0.11, 0.045, 0, -0.08, 0.06);
    const mag = box(g, 0.035, 0.17, 0.045, 0, -0.11, -0.09, M.blue);
    box(g, 0.04, 0.05, 0.16, 0, -0.01, 0.2, M.black);
    ironSight(g, 0.052, 0.08, -0.15);
    return { sight: [0, 0.055, -0.03], muzzle: [0, 0.01, -0.29], grip: [0, -0.08, 0.065], fore: [0, -0.035, -0.15], mag };
  },
  shotgun(g) {
    box(g, 0.07, 0.07, 0.4, 0, -0.01, -0.02);
    cyl(g, 0.02, 0.38, 0, 0.008, -0.4);
    const pump = box(g, 0.06, 0.05, 0.15, 0, -0.045, -0.3, M.wood);
    box(g, 0.06, 0.1, 0.22, 0, -0.055, 0.27, M.wood);
    box(g, 0.05, 0.1, 0.045, 0, -0.08, 0.1);
    // 高位鬼环照门 + 准星柱：瞄具抬高，开镜时枪身在画面下方，不挡视线
    box(g, 0.01, 0.04, 0.02, 0, 0.042, -0.02, M.black);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.0025, 8, 20), M.black);
    ring.position.set(0, 0.072, -0.02);
    g.add(ring);
    box(g, 0.006, 0.05, 0.01, 0, 0.045, -0.57, M.black);
    box(g, 0.007, 0.007, 0.008, 0, 0.072, -0.57, M.yellow);
    return { sight: [0, 0.072, -0.02], muzzle: [0, 0.008, -0.6], adsZ: 0.5, grip: [0, -0.08, 0.105], fore: [0, -0.06, -0.3], pump, shells: true };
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
    const mag = box(g, 0.045, 0.05, 0.08, 0, -0.06, -0.06, M.black);
    const bolt = box(g, 0.04, 0.012, 0.012, 0.05, 0.02, 0.06, M.steel); // 拉栓
    return { sight: [0, 0.085, -0.06], muzzle: [0, 0.015, -0.74], grip: [0, -0.08, 0.105], fore: [0, -0.035, -0.27], mag, bolt };
  },
  lmg(g) {
    box(g, 0.09, 0.1, 0.48, 0, -0.015, 0);
    cyl(g, 0.022, 0.32, 0, 0.005, -0.4);
    const mag = box(g, 0.1, 0.11, 0.13, 0, -0.12, -0.05, M.green);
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
    return { sight: [0, 0.095, 0.1], muzzle: [0, 0.005, -0.57], adsZ: 0.42, grip: [0, -0.1, 0.125], fore: [0, -0.075, -0.2], mag };
  },
  pistol(g) {
    box(g, 0.042, 0.05, 0.2, 0, 0, -0.05);
    const grip = box(g, 0.04, 0.11, 0.05, 0, -0.075, 0.03);
    grip.rotation.x = 0.2;
    const mag = box(g, 0.034, 0.03, 0.04, 0, -0.13, 0.045, M.black);
    mag.rotation.x = 0.2;
    box(g, 0.006, 0.012, 0.006, 0, 0.031, -0.14);
    box(g, 0.006, 0.012, 0.006, -0.01, 0.031, 0.04);
    box(g, 0.006, 0.012, 0.006, 0.01, 0.031, 0.04);
    return { sight: [0, 0.033, -0.04], muzzle: [0, 0.005, -0.16], rest: [0.15, -0.13, -0.36], grip: [0, -0.07, 0.035], fore: [-0.03, -0.09, 0.03], mag, pistol: true };
  },
  revolver(g) {
    cyl(g, 0.016, 0.18, 0, 0.012, -0.16, M.steel);
    const drum = cyl(g, 0.034, 0.06, 0, -0.002, -0.04, M.steel, 6);
    box(g, 0.035, 0.05, 0.1, 0, 0.005, 0.0, M.steel);
    const grip = box(g, 0.038, 0.11, 0.05, 0, -0.07, 0.05, M.wood);
    grip.rotation.x = 0.3;
    box(g, 0.006, 0.014, 0.008, 0, 0.034, -0.24, M.black);
    return { sight: [0, 0.036, -0.04], muzzle: [0, 0.012, -0.26], rest: [0.15, -0.13, -0.36], grip: [0, -0.065, 0.055], fore: [-0.03, -0.085, 0.05], drum, pistol: true };
  },
};

// ---------- 手 ----------
// 握拳的手套：被握的柄沿局部 Y 轴穿过原点；手背朝 +X，手指从 -Z 绕过去，手腕在 +Z
// 半指战术手套：手掌、手背和第一节手指是皮革，后两节手指露出皮肤
const HAND = {
  glove: new THREE.MeshStandardMaterial({ color: 0x3b342e, roughness: 0.72 }),
  skin: new THREE.MeshStandardMaterial({ color: 0xc28a68, roughness: 0.6 }),
  knuckle: new THREE.MeshStandardMaterial({ color: 0x24211f, roughness: 0.6 }),
  pad: new THREE.MeshStandardMaterial({ color: 0x2a2724, roughness: 0.55 }),
  sleeve: new THREE.MeshStandardMaterial({ color: 0x3a4a3a, roughness: 0.95 }),
  cuff: new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.9 }),
};

// 手指是三节关节，可以握拳也可以张开（转刀时张开手，让刀从手旁边转过去，不会穿模）
// 三节加起来要能绕柄大半圈，指尖回到掌心，柄才是被“握在里面”的
const PHALANX = [0.042, 0.031, 0.024];

// 圆角的“块”：超椭球（e 越小越方），taper 让 +Z 那头变窄，arch 让 +X 面拱起来（手背的弧度）
function slab(hx, hy, hz, { e = 0.4, taper = 0, arch = 0 } = {}) {
  const geo = new THREE.SphereGeometry(1, 24, 18);
  const p = geo.attributes.position;
  const f = (v) => Math.sign(v) * Math.abs(v) ** e;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const k = 1 - taper * (f(z) * 0.5 + 0.5);
    let X = f(x) * hx;
    const Y = f(y) * hy * k;
    if (X > 0) X += arch * (1 - Math.min(1, Math.abs(f(y)) ** 2));
    p.setXYZ(i, X, Y, f(z) * hz);
  }
  geo.computeVertexNormals();
  return geo;
}
const OPEN_CURL = [0.05, 0.05, 0.03];
// tilt：手掌连同手腕绕 X 轴往小指那侧斜过去。真人握刀时刀柄是斜着穿过手心的（从食指根到小鱼际），
// 再加上手腕上翘，刀柄和前臂的夹角大约 120°，而不是 90°
export function buildFist(r = 0.016, { tilt = 0 } = {}) {
  const g = new THREE.Group();
  const palmG = new THREE.Group();
  palmG.rotation.x = tilt;
  g.add(palmG);
  // 手掌：扁平、圆角、往手腕方向收窄，手背微微拱起
  const back = new THREE.Mesh(slab(0.0135, 0.04, 0.04, { e: 0.42, taper: 0.2, arch: 0.004 }), HAND.glove);
  back.position.set(r + 0.009, -0.002, 0.027);
  back.rotation.y = -0.12; // 指根那头往掌心收
  palmG.add(back);
  // 手背上的硬质护指（战术手套）
  const pad = new THREE.Mesh(slab(0.004, 0.034, 0.011, { e: 0.35, arch: 0.002 }), HAND.pad);
  pad.position.set(r + 0.022, 0, 0.004);
  pad.rotation.y = -0.35;
  palmG.add(pad);
  // 四根手指（食指在 +Y）。关节绕局部 Y 轴弯，正角度往掌心（-X）弯。
  // 每根手指长短粗细不一样，指根（掌指关节）也不在一条直线上：中指最长，小指最短、指根更靠后
  const FINGERS = [
    { y: 0.026, phi: 0.45, len: 1.0, t: 0.0086 },  // 食指
    { y: 0.0075, phi: 0.36, len: 1.08, t: 0.009 }, // 中指
    { y: -0.0115, phi: 0.22, len: 1.0, t: 0.0086 }, // 无名指
    { y: -0.0285, phi: 0.05, len: 0.8, t: 0.0074 }, // 小指
  ];
  const fingers = [];
  for (const F of FINGERS) {
    const t = F.t;
    const R = r + t + 0.002;
    const root = new THREE.Group();
    root.position.set(R * Math.cos(F.phi), F.y, -R * Math.sin(F.phi));
    g.add(root);
    const k = new THREE.Mesh(new THREE.SphereGeometry(t * 1.05, 10, 8), HAND.knuckle);
    k.position.copy(root.position);
    k.scale.set(0.9, 1.1, 1);
    g.add(k);
    const joints = [];
    const Ls = PHALANX.map((L) => L * F.len);
    let parent = root;
    Ls.forEach((L, j) => {
      const joint = j === 0 ? root : new THREE.Group();
      if (j > 0) { joint.position.z = -Ls[j - 1]; parent.add(joint); }
      const tj = t * (j === 2 ? 0.88 : 1); // 指尖那节细一点
      const geo = new THREE.CapsuleGeometry(tj, L, 4, 8);
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, 0, -L / 2);
      const seg = new THREE.Mesh(geo, j === 0 ? HAND.glove : HAND.skin);
      seg.scale.set(0.9, 1.08, 1); // 手指横截面略扁
      joint.add(seg);
      joints.push(joint);
      parent = joint;
    });
    // 握拳时每个关节的角度：让手指贴着半径 R 的圆绕过去
    const d = Ls.map((L) => L / R);
    const fist = [F.phi + d[0] / 2, (d[0] + d[1]) / 2, (d[1] + d[2]) / 2];
    fingers.push({ joints, fist });
  }
  // 拇指：掌根的大鱼际肌 + 两节。握拳时从掌心那边绕出来，压在食指、中指的外侧；张开时贴在手的侧面
  const thenar = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 10), HAND.glove);
  thenar.scale.set(0.014, 0.022, 0.017);
  g.add(thenar);
  const thumbSeg = [0.034, 0.03].map((L, i) => {
    const geo = new THREE.CapsuleGeometry(i ? 0.0088 : 0.0105, L, 4, 8);
    geo.translate(0, L / 2, 0);
    const m = new THREE.Mesh(geo, i ? HAND.skin : HAND.glove);
    m.userData.L = L;
    g.add(m);
    return m;
  });
  const TF = [new THREE.Vector3(-0.016, 0.03, 0.036), new THREE.Vector3(-0.044, 0.034, 0.006), new THREE.Vector3(-0.036, 0.017, -0.026)];
  const TO = [new THREE.Vector3(0.01, 0.028, 0.034), new THREE.Vector3(r + 0.012, 0.055, 0.022), new THREE.Vector3(r + 0.012, 0.082, 0.01)];
  TF[0].applyAxisAngle(new THREE.Vector3(1, 0, 0), tilt);
  TO[0].applyAxisAngle(new THREE.Vector3(1, 0, 0), tilt);
  const tp = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const tdir = new THREE.Vector3();
  const UPV = new THREE.Vector3(0, 1, 0);
  // 手腕（前臂从这里接出去）
  const wrist = new THREE.Object3D();
  wrist.position.set(r + 0.004, -0.006, 0.056);
  palmG.add(wrist);
  // 手腕：比前臂扁，左右宽、前后薄，从手掌平滑过渡过去
  const cuff = new THREE.Mesh(slab(0.0155, 0.029, 0.022, { e: 0.6 }), HAND.glove);
  cuff.position.copy(wrist.position).add(new THREE.Vector3(0.004, 0.002, -0.006));
  palmG.add(cuff);
  g.userData.wrist = wrist;
  // c = 1 握拳，0 张开
  g.userData.setCurl = (c) => {
    for (const f of fingers) f.joints.forEach((j, n) => { j.rotation.y = OPEN_CURL[n] + (f.fist[n] - OPEN_CURL[n]) * c; });
    for (let i = 0; i < 3; i++) tp[i].lerpVectors(TO[i], TF[i], c);
    thenar.position.copy(tp[0]);
    thumbSeg.forEach((m, i) => {
      tdir.subVectors(tp[i + 1], tp[i]);
      const len = tdir.length();
      m.position.copy(tp[i]);
      m.quaternion.setFromUnitVectors(UPV, tdir.normalize());
      m.scale.y = len / m.userData.L;
    });
  };
  g.userData.setCurl(1);
  return g;
}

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

export function buildGun(id, { hands = true } = {}) {
  const group = new THREE.Group();
  const spec = GUN_BUILDERS[id](group);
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
    const r = buildFist(0.017);
    placeFist(r, spec.grip, [0, 1, spec.pistol ? -0.25 : -0.2], [0.3, -0.4, 1]);
    group.add(r);
    const l = buildFist(0.017);
    if (spec.pistol) placeFist(l, spec.fore, [0.2, 1, -0.3], [-0.6, -0.6, 0.6]); // 左手包住右手
    else placeFist(l, spec.fore, [0, 0, -1], [-0.4, -1, 0.2]);
    group.add(l);
    vm.handR = r;
    vm.handL = l;
    vm.handLRest = l.position.clone();
  }
  return vm;
}

// ---------- 前臂 ----------
// 前臂不挂在武器上：每帧从手腕连到画面外的“手肘”点，这样不管武器怎么转，手和胳膊都是接上的
const ELBOW_R = new THREE.Vector3(0.36, -0.5, 0.12);
const ELBOW_L = new THREE.Vector3(-0.3, -0.55, 0.02);
function forearmMesh() {
  const g = new THREE.Group();
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.046, 1, 16, 1, true), HAND.sleeve);
  sleeve.geometry.translate(0, 0.5, 0);
  sleeve.position.y = 0.035;
  g.add(sleeve);
  const glove = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.06, 14), HAND.cuff);
  glove.position.y = 0.02;
  g.add(glove);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.033, 0.018, 14), HAND.sleeve);
  band.position.y = 0.045;
  g.add(band);
  g.userData.sleeve = sleeve;
  g.visible = false;
  return g;
}

export function createArms(scene) {
  const R = forearmMesh();
  const L = forearmMesh();
  scene.add(R, L);
  const w = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const q = new THREE.Quaternion();
  const ext = new THREE.Vector3();
  const BIAS = new THREE.Vector3(0.35, -0.55, 0.3);
  const n = new THREE.Vector3();
  const e = new THREE.Vector3();
  function set(arm, hand, elbow, follow) {
    if (!hand || !hand.visible) { arm.visible = false; return; }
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
    dir.subVectors(elbow, w);
    const len = dir.length();
    dir.normalize();
    arm.visible = true;
    arm.position.copy(w);
    arm.quaternion.setFromUnitVectors(up, dir);
    arm.userData.sleeve.scale.y = len;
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
    ss.updateMatrixWorld(true);
  });
}

// 每种刀的握持姿势（mount 的旋转，'YXZ'）和腰间位置。手和刀一起转，前臂自动接到画面外
// flip：反手握（刀身从小指那头伸出来）
// 正手：blade 是刀尖方向，arm 是手腕到手肘的方向（都在武器局部空间），据此算出整只手的朝向
const FWD = { blade: [-0.3, 0.62, -0.72], arm: [0.3, -0.5, 0.8], rest: [0.2, -0.17, -0.38] };
export const KNIFE_POSE = {
  forward: { ...FWD },
  reverse: { rot: [2.4, 0.4, 0], rest: [0.2, -0.08, -0.4], flip: true },
  butterfly: { ...FWD },
  karambit: { rot: [2.4, 0.4, 0], rest: [0.2, -0.08, -0.4], flip: true },
  kabar: { ...FWD },
};
const KNIFE_TILT = 0.5;
function poseQuat(p) {
  const y = new THREE.Vector3(...p.blade).normalize();
  const e = new THREE.Vector3(...p.arm).normalize();
  // 手的手腕方向是 (0, -sin t, cos t)：z = (e + sin t·y) / cos t，再和 y 正交
  const z = e.addScaledVector(y, Math.sin(KNIFE_TILT));
  z.addScaledVector(y, -z.dot(y)).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  // mount 空间里：手背 = +X，拇指（刀尖）= -Z，手腕 = +Y
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, z, y.clone().negate()));
}

// 刀形空间里刀柄中心的位置（拳头握在这里）
const HANDLE_C = [-0.055, 0.013, 0];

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
  if (p.blade) vm.mount.quaternion.copy(poseQuat(p));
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
  ss.position.set(-HANDLE_C[0], -HANDLE_C[1], 0); // 让刀柄中心落在原点（手心）
  flip.add(ss);
  // 手不跟着检视转，单独挂在 mount 上
  const handOrient = new THREE.Group();
  handOrient.rotation.y = Math.PI / 2;
  mount.add(handOrient);
  const fist = buildFist(0.015, { tilt: KNIFE_TILT });
  placeFist(fist, [0, 0, 0], [1, 0, 0], [0, 1, 0]);
  handOrient.add(fist);
  const vm = { id: 'knife', type, kind: 'knife', group, mount, knife: twirl, handR: fist, rest: new THREE.Vector3(), spinTurns: SPIN[type].draw };
  poseKnife(vm);
  if (EXT_KNIVES[type]) loadExternalKnife(type, ss, vm);
  else Object.assign(vm, KNIFE_BUILDERS[type](ss));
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
