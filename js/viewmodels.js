// 第一人称武器模型 + 检视/攻击动画。全部用简单几何体拼出来（不需要模型文件）。
// 约定：模型局部坐标 -Z 朝前，原点大致在握把处。
import * as THREE from './vendor/three.module.min.js';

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
    box(g, 0.075, 0.085, 0.42, 0, 0, -0.02);
    cyl(g, 0.02, 0.38, 0, 0.02, -0.4);
    box(g, 0.06, 0.055, 0.15, 0, -0.035, -0.3, M.wood);
    box(g, 0.06, 0.1, 0.22, 0, -0.04, 0.27, M.wood);
    box(g, 0.05, 0.1, 0.045, 0, -0.08, 0.1);
    box(g, 0.01, 0.012, 0.01, 0, 0.046, -0.57, M.yellow);
    return { sight: [0, 0.048, -0.1], muzzle: [0, 0.02, -0.6] };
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
    box(g, 0.1, 0.12, 0.48, 0, 0, 0);
    cyl(g, 0.022, 0.32, 0, 0.02, -0.4);
    box(g, 0.1, 0.11, 0.13, 0, -0.11, -0.05, M.green);
    box(g, 0.02, 0.04, 0.18, 0, 0.08, -0.02, M.black);
    box(g, 0.06, 0.12, 0.05, 0, -0.1, 0.12);
    box(g, 0.07, 0.1, 0.2, 0, -0.02, 0.32, M.black);
    ironSight(g, 0.075, 0.14, -0.2);
    return { sight: [0, 0.078, 0], muzzle: [0, 0.02, -0.57] };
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
  // 开镜时把瞄具中心放到镜头正前方 0.36 米处
  const ads = new THREE.Vector3(0, -sight.y, -0.36 - sight.z);
  const rest = new THREE.Vector3(...(spec.rest || [0.2, -0.2, -0.45]));
  return { id, kind: 'gun', group, flash, ads, rest, muzzle: new THREE.Vector3(...spec.muzzle) };
}

// ---------- 刀 ----------
function blade(parent, len, w, x, y, z) {
  const b = box(parent, 0.005, w, len, x, y, z, M.steel);
  // 刀尖：斜切的小块
  const tip = box(parent, 0.005, w * 0.7, w * 0.7, x, y + w * 0.12, z - len / 2 - w * 0.15, M.steel);
  tip.rotation.x = Math.PI / 4;
  return b;
}

const KNIFE_BUILDERS = {
  // 正手：刀刃朝前
  forward(k) {
    box(k, 0.026, 0.03, 0.12, 0, 0, 0.0, M.black);
    box(k, 0.05, 0.014, 0.012, 0, 0, -0.065, M.steel);
    blade(k, 0.19, 0.034, 0, 0.004, -0.165);
    return {};
  },
  // 反手：刀刃从拳头下方朝下伸出
  reverse(k) {
    const inner = new THREE.Group();
    inner.rotation.x = Math.PI / 2 + 0.35;
    k.add(inner);
    box(inner, 0.026, 0.03, 0.12, 0, 0, 0, M.black);
    box(inner, 0.05, 0.014, 0.012, 0, 0, -0.065, M.steel);
    blade(inner, 0.2, 0.036, 0, 0.004, -0.17);
    return {};
  },
  // 蝴蝶刀：两片把手绕刀根转动，可以开合
  butterfly(k) {
    blade(k, 0.12, 0.028, 0, 0, -0.12);
    const handles = [];
    for (const s of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(s * 0.009, 0, -0.06);
      k.add(pivot);
      const h = box(pivot, 0.011, 0.026, 0.125, 0, 0, 0.0625, s < 0 ? M.blue : M.steel);
      h.userData.side = s;
      handles.push(pivot);
    }
    return { handles };
  },
  // 爪刀：弯刀 + 尾部指环，检视时绕指环旋转
  karambit(k) {
    const pivot = new THREE.Group(); // 原点 = 指环
    pivot.position.set(0, 0, 0.07);
    k.add(pivot);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.006, 8, 20), M.black);
    ring.rotation.y = Math.PI / 2;
    pivot.add(ring);
    box(pivot, 0.022, 0.03, 0.1, 0, 0.0, -0.07, M.black);
    const arc = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.007, 6, 24, Math.PI * 0.62), M.steel);
    arc.rotation.y = Math.PI / 2;
    arc.rotation.x = Math.PI;
    arc.scale.set(1, 1, 0.5);
    arc.position.set(0, -0.06, -0.12);
    pivot.add(arc);
    return { spin: pivot };
  },
};

export function buildKnife(type) {
  const group = new THREE.Group();
  box(group, 0.085, 0.085, 0.1, 0, -0.01, 0.06, M.glove); // 拳头/手套
  const k = new THREE.Group();
  group.add(k);
  const extra = KNIFE_BUILDERS[type](k);
  return { id: 'knife', type, kind: 'knife', group, knife: k, rest: new THREE.Vector3(0.2, -0.22, -0.42), ...extra };
}

// ---------- 动画 ----------
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

// 检视动画：t 从 0 到 1。直接改模型的 position/rotation 偏移（在默认姿态基础上）
export const INSPECT_MS = { gun: 2600, forward: 2400, reverse: 2400, butterfly: 3000, karambit: 2600 };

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
  switch (vm.type) {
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
      // 把手开合三次，整体跟着甩
      const flips = 3;
      const ph = (t * flips) % 1;
      const open = Math.sin(Math.PI * ph);
      for (const h of vm.handles) {
        const s = h.children[0].userData.side;
        h.rotation.y = s * open * Math.PI;
      }
      vm.knife.rotation.z = a * Math.sin(Math.PI * 2 * t * flips) * 0.8;
      rot.y += a * 0.5;
      break;
    }
    case 'karambit':
      // 绕指环转两圈
      vm.spin.rotation.x = ease(Math.min(1, t / 0.8)) * Math.PI * 4;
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
