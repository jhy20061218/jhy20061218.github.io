// 第一人称的手：用真实的蒙皮手模型（WebXR generic-hand，MIT，Copyright 2019 Amazon），
// 一整块连续的皮肤网格 + 25 根骨骼，手指弯曲时皮肤跟着变形。
//
// 对外的接口和以前用球、胶囊拼的拳头一样（见 buildHand）：
//   “拳头空间”里被握的柄沿 Y 轴穿过原点；手背朝 +X，手腕在 +Z，手指从 -Z 绕过柄；
//   食指和拇指在 +Y 那头（左手镜像后在 -Y）。
//   g.userData.wrist：手腕点（前臂从这里接出去）；g.userData.setCurl(c)：1 握紧，0 张开。
// 模型是异步加载的：buildHand 先返回空的组，加载好以后再把手放进去。
import * as THREE from './vendor/three.module.min.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';

const URL = 'assets/hands/right.glb?v=1';
const FINGERS = ['index', 'middle', 'ring', 'pinky'];
const PH = ['phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip'];
const THUMB = ['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip'];
const parentOf = (n) => {
  if (n === 'wrist') return null;
  if (n.startsWith('thumb')) { const i = THUMB.indexOf(n); return i ? THUMB[i - 1] : 'wrist'; }
  const f = n.split('-')[0];
  if (n.endsWith('metacarpal')) return 'wrist';
  const i = PH.indexOf(n.slice(f.length + 8));
  return i ? `${f}-finger-${PH[i - 1]}` : `${f}-finger-metacarpal`;
};

// 半指战术手套：手掌、手背、指根那节是皮革，手指后两节和拇指尖露出皮肤。
// 用顶点色区分，按骨骼权重算出每个顶点“露皮肤”的程度，交界处是一条柔和的边
const GLOVE = new THREE.Color(0x4a3e33);
const SKIN = new THREE.Color(0xc4917a);
const BARE = new Set(['thumb-phalanx-distal', 'thumb-tip']);
for (const f of FINGERS) for (const p of PH.slice(1)) BARE.add(`${f}-finger-${p}`);
const MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0 });
// 皮革比皮肤更粗糙一点：在着色器里用顶点色的亮度区分粗糙度
MAT.onBeforeCompile = (s) => {
  s.fragmentShader = s.fragmentShader.replace('#include <roughnessmap_fragment>',
    '#include <roughnessmap_fragment>\n\tfloat bare = smoothstep(0.08, 0.3, vColor.r);\n\troughnessFactor = mix(0.78, 0.5, bare);');
};


// 细分一次让轮廓变圆：每个三角形分成 4 个，新顶点放在曲面三角形（PN triangle）的边中点上，
// 骨骼权重取两端的合并（保留最大的 4 个）。法线按位置焊接后计算，UV 接缝处不会裂开
function subdivide(geo) {
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const si = geo.attributes.skinIndex;
  const sw = geo.attributes.skinWeight;
  const idx = geo.index.array;
  const n = pos.count;
  // 按位置焊接的法线
  const key = (i) => `${pos.getX(i).toFixed(5)},${pos.getY(i).toFixed(5)},${pos.getZ(i).toFixed(5)}`;
  const weld = new Map();
  const wid = new Int32Array(n);
  for (let i = 0; i < n; i++) { const k = key(i); if (!weld.has(k)) weld.set(k, weld.size); wid[i] = weld.get(k); }
  const acc = new Float32Array(weld.size * 3);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  for (let t = 0; t < idx.length; t += 3) {
    a.fromBufferAttribute(pos, idx[t]); b.fromBufferAttribute(pos, idx[t + 1]); c.fromBufferAttribute(pos, idx[t + 2]);
    e1.subVectors(b, a).cross(e2.subVectors(c, a)); // 面积加权
    for (let k = 0; k < 3; k++) { const w = wid[idx[t + k]] * 3; acc[w] += e1.x; acc[w + 1] += e1.y; acc[w + 2] += e1.z; }
  }
  const N = (i, out) => out.set(acc[wid[i] * 3], acc[wid[i] * 3 + 1], acc[wid[i] * 3 + 2]).normalize();
  const P = [], U = [], SI = [], SW = [];
  for (let i = 0; i < n; i++) {
    P.push(pos.getX(i), pos.getY(i), pos.getZ(i)); U.push(uv.getX(i), uv.getY(i));
    for (let k = 0; k < 4; k++) { SI.push(si.getComponent(i, k)); SW.push(sw.getComponent(i, k)); }
  }
  const mids = new Map();
  const n0 = new THREE.Vector3(), n1 = new THREE.Vector3(), d = new THREE.Vector3();
  const mid = (i, j) => {
    const k = i < j ? `${i}_${j}` : `${j}_${i}`;
    if (mids.has(k)) return mids.get(k);
    a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, j);
    N(i, n0); N(j, n1);
    d.subVectors(b, a);
    const w01 = d.dot(n0), w10 = -d.dot(n1);
    const m = a.clone().add(b).multiplyScalar(0.5).addScaledVector(n0, -w01 / 8).addScaledVector(n1, -w10 / 8);
    const id = P.length / 3;
    P.push(m.x, m.y, m.z);
    U.push((U[i * 2] + U[j * 2]) / 2, (U[i * 2 + 1] + U[j * 2 + 1]) / 2);
    const w = new Map();
    for (const v of [i, j]) for (let q = 0; q < 4; q++) {
      const bi = SI[v * 4 + q], bw = SW[v * 4 + q] / 2;
      if (bw > 0) w.set(bi, (w.get(bi) || 0) + bw);
    }
    const top = [...w.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4);
    const sum = top.reduce((s0, x) => s0 + x[1], 0) || 1;
    for (let q = 0; q < 4; q++) { SI.push(top[q] ? top[q][0] : 0); SW.push(top[q] ? top[q][1] / sum : 0); }
    mids.set(k, id);
    return id;
  };
  const I = [];
  for (let t = 0; t < idx.length; t += 3) {
    const [v0, v1, v2] = [idx[t], idx[t + 1], idx[t + 2]];
    const m01 = mid(v0, v1), m12 = mid(v1, v2), m20 = mid(v2, v0);
    I.push(v0, m01, m20, m01, v1, m12, m20, m12, v2, m01, m12, m20);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
  g.setIndex(I);
  return g;
}

// 按位置焊接的平滑法线（UV 接缝两边的顶点法线一致，不会出现一条亮线）
function weldedNormals(geo) {
  geo.computeVertexNormals();
  const pos = geo.attributes.position, nor = geo.attributes.normal;
  const m = new Map();
  for (let i = 0; i < pos.count; i++) {
    const k = `${pos.getX(i).toFixed(5)},${pos.getY(i).toFixed(5)},${pos.getZ(i).toFixed(5)}`;
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(i);
  }
  const v = new THREE.Vector3();
  for (const ids of m.values()) {
    if (ids.length < 2) continue;
    v.set(0, 0, 0);
    for (const i of ids) v.x += nor.getX(i), v.y += nor.getY(i), v.z += nor.getZ(i);
    v.normalize();
    for (const i of ids) nor.setXYZ(i, v.x, v.y, v.z);
  }
}

let tpl = null; // { geo, rest: Map(name -> world Matrix4), names, inverses }
const pending = new Set();
const loader = new GLTFLoader();
loader.load(URL, (gltf) => {
  let src = null;
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => { if (o.isSkinnedMesh) src = o; });
  if (!src) return;
  const names = src.skeleton.bones.map((b) => b.name);
  const rest = new Map(src.skeleton.bones.map((b) => [b.name, b.matrixWorld.clone()]));
  const geo = subdivide(src.geometry);
  // 顶点色：皮肤 / 手套
  const ji = geo.attributes.skinIndex;
  const jw = geo.attributes.skinWeight;
  const col = new Float32Array(ji.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < ji.count; i++) {
    let bare = 0;
    for (let k = 0; k < 4; k++) if (BARE.has(names[ji.getComponent(i, k)])) bare += jw.getComponent(i, k);
    c.copy(GLOVE).lerp(SKIN, THREE.MathUtils.smoothstep(bare, 0.35, 0.65));
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  weldedNormals(geo);
  tpl = { geo, rest, names, inverses: src.skeleton.boneInverses.map((m) => m.clone()) };
  for (const g of pending) populate(g);
  pending.clear();
}, undefined, (e) => console.warn('手模型加载失败', e));

// 新建一套骨骼（按父子关系串起来）和蒙皮网格
function instance() {
  const bones = new Map();
  for (const n of tpl.names) { const b = new THREE.Bone(); b.name = n; bones.set(n, b); }
  const inv = new THREE.Matrix4();
  for (const n of tpl.names) {
    const b = bones.get(n);
    const p = parentOf(n);
    const m = tpl.rest.get(n).clone();
    if (p) { bones.get(p).add(b); m.premultiply(inv.copy(tpl.rest.get(p)).invert()); }
    m.decompose(b.position, b.quaternion, b.scale);
  }
  const mesh = new THREE.SkinnedMesh(tpl.geo, MAT);
  mesh.add(bones.get('wrist'));
  mesh.bind(new THREE.Skeleton(tpl.names.map((n) => bones.get(n)), tpl.inverses), new THREE.Matrix4());
  mesh.frustumCulled = false;
  return { mesh, bones };
}

// ---------- 摆姿势 ----------
// 模型空间：手指朝 -Y，手背朝 +X，拇指在 -Z。转到拳头空间：模型 Y -> 拳头 Z，模型 Z -> 拳头 -Y
const TO_FIST = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
const AX = new THREE.Vector3(1, 0, 0); // 每节骨骼的弯曲轴（局部 X），负角度往掌心弯
const OPEN = [0.12, 0.1, 0.06]; // 张开时每个关节的弯曲
const SPREAD = { index: -0.05, middle: 0, ring: 0.06, pinky: 0.14 }; // 握拳时手指收拢（绕手背法线转）
const FINGER_T = 0.0085; // 手指半厚
const THUMB_OUT = 0.017; // 拇指压在手指外侧，离手指中心线多远
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();

const poseCache = new Map();
// 算出握住半径 r 的柄时每个关节的旋转（只和 r、tilt 有关，算一次缓存起来）
function solvePose(r, tilt) {
  const key = `${r}|${tilt}`;
  if (poseCache.has(key)) return poseCache.get(key);
  const { mesh, bones } = instance();
  const holder = new THREE.Group();
  const inner = new THREE.Group();
  holder.add(inner);
  inner.add(mesh);
  inner.quaternion.copy(TO_FIST);
  // tilt：手掌绕 X 轴往小指那侧斜（柄斜着穿过手心）
  holder.quaternion.setFromAxisAngle(AX, tilt);
  // 柄放在中指根下方、贴着手心
  holder.updateMatrixWorld(true);
  const mk = bones.get('middle-finger-phalanx-proximal').getWorldPosition(new THREE.Vector3());
  const ik = bones.get('index-finger-phalanx-proximal').getWorldPosition(new THREE.Vector3());
  const pk = bones.get('pinky-finger-phalanx-proximal').getWorldPosition(new THREE.Vector3());
  const handle = new THREE.Vector3(mk.x - (r + 0.0135), (ik.y + pk.y) / 2 - 0.006, mk.z - 0.002);
  holder.position.copy(handle).negate();
  holder.updateMatrixWorld(true);
  const R = r + FINGER_T;
  const dist = (b) => { b.getWorldPosition(_v); return Math.hypot(_v.x, _v.z); };
  const angles = {};
  const rot0 = new Map(tpl.names.map((n) => [n, bones.get(n).quaternion.clone()]));
  // 每根手指：从指根开始，一节一节往掌心弯，直到下一节的关节刚好贴到柄上
  for (const f of FINGERS) {
    const chain = PH.map((p) => bones.get(`${f}-finger-${p}`));
    const a = [];
    // 收拢：握拳时手指并在一起
    const s = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), SPREAD[f]);
    chain[0].quaternion.copy(rot0.get(chain[0].name)).multiply(s);
    for (let j = 0; j < 3; j++) {
      const bone = chain[j];
      const base = bone.quaternion.clone();
      const set = (t) => { bone.quaternion.copy(base).multiply(_q.setFromAxisAngle(AX, -t)); bone.updateMatrixWorld(true); };
      const target = j === 2 ? R - 0.002 : R; // 指尖压进掌心一点
      let lo = -0.2, hi = null, best = 0, bestD = 1e9;
      for (let t = -0.2; t <= 2.4; t += 0.02) {
        set(t);
        const d = dist(chain[j + 1]) - target;
        if (Math.abs(d) < bestD) { bestD = Math.abs(d); best = t; }
        if (d <= 0) { hi = t; break; }
        lo = t;
      }
      let t = best;
      if (hi !== null) {
        for (let k = 0; k < 20; k++) {
          const mid = (lo + hi) / 2;
          set(mid);
          if (dist(chain[j + 1]) - target > 0) lo = mid; else hi = mid;
        }
        t = (lo + hi) / 2;
      }
      set(t);
      a.push(t);
    }
    angles[f] = { spread: s, curl: a };
  }
  // 拇指：从手心那侧绕过来，指尖压在食指第二节外侧（离柄比手指外表面再远一个拇指半径）
  holder.updateMatrixWorld(true);
  // 目标点：食指中节中点，沿柄的径向往外推（两层：手指厚度 + 拇指半径）
  const a1 = bones.get('index-finger-phalanx-intermediate').getWorldPosition(new THREE.Vector3());
  const a2 = bones.get('index-finger-phalanx-distal').getWorldPosition(new THREE.Vector3());
  const mid = a1.add(a2).multiplyScalar(0.5);
  const radial = new THREE.Vector3(mid.x, 0, mid.z).normalize();
  const tgt = mid.clone().addScaledVector(radial, THUMB_OUT);
  tgt.y -= 0.004;
  const tchain = THUMB.map((n) => bones.get(n));
  const tip = tchain[3];
  const wp = new THREE.Vector3();
  const wq = new THREE.Quaternion();
  const toT = new THREE.Vector3();
  const toE = new THREE.Vector3();
  for (let it = 0; it < 40; it++) {
    for (let j = 2; j >= 0; j--) {
      const b = tchain[j];
      b.getWorldPosition(wp);
      tip.getWorldPosition(toE).sub(wp);
      toT.copy(tgt).sub(wp);
      if (toE.lengthSq() < 1e-10 || toT.lengthSq() < 1e-10) continue;
      const dq = new THREE.Quaternion().setFromUnitVectors(toE.normalize(), toT.normalize());
      b.getWorldQuaternion(wq);
      // 世界空间的旋转 dq 换到骨骼局部：q' = q · (wq⁻¹ · dq · wq)
      const local = wq.clone().invert().multiply(dq).multiply(wq);
      if (j > 0) {
        // 后两节只能像铰链一样弯（绕局部 X）
        const ax = new THREE.Vector3(local.x, local.y, local.z);
        const ang = 2 * Math.atan2(ax.dot(AX), local.w);
        local.setFromAxisAngle(AX, THREE.MathUtils.clamp(ang, -0.5, 0.5));
      }
      local.slerp(new THREE.Quaternion(), 0.5); // 每次只走一半，收敛得平滑
      b.quaternion.multiply(local);
      b.updateMatrixWorld(true);
    }
  }
  angles.thumb = tchain.slice(0, 3).map((b) => b.quaternion.clone());
  const rest = new Map(rot0);
  const pose = { angles, rest, offset: holder.position.clone(), tiltQ: holder.quaternion.clone() };
  poseCache.set(key, pose);
  return pose;
}

function populate(g) {
  const { r, tilt, left } = g.userData.opts;
  const pose = solvePose(r, tilt);
  const { mesh, bones } = instance();
  const holder = new THREE.Group();
  holder.quaternion.copy(pose.tiltQ);
  holder.position.copy(pose.offset);
  const inner = new THREE.Group();
  inner.quaternion.copy(TO_FIST);
  inner.add(mesh);
  holder.add(inner);
  const mirror = new THREE.Group();
  if (left) mirror.scale.y = -1;
  mirror.add(holder);
  g.add(mirror);
  g.userData.bones = bones;
  // 手腕点挂在手腕骨骼上，往前臂方向退一点（模型在手腕处是截断的）
  const wrist = g.userData.wrist;
  bones.get('wrist').add(wrist);
  wrist.position.set(0, 0, 0.016); // 骨骼局部 +Z 朝前臂
  const thumbOpen = THUMB.slice(0, 3).map((n) => pose.rest.get(n));
  const tmp = new THREE.Quaternion();
  g.userData.apply = (c) => {
    for (const f of FINGERS) {
      const A = pose.angles[f];
      PH.slice(0, 3).forEach((p, j) => {
        const b = bones.get(`${f}-finger-${p}`);
        b.quaternion.copy(pose.rest.get(b.name));
        if (j === 0) b.quaternion.multiply(tmp.identity().slerp(A.spread, c));
        b.quaternion.multiply(tmp.setFromAxisAngle(AX, -(OPEN[j] + (A.curl[j] - OPEN[j]) * c)));
      });
    }
    THUMB.slice(0, 3).forEach((n, j) => bones.get(n).quaternion.slerpQuaternions(thumbOpen[j], pose.angles.thumb[j], c));
  };
  g.userData.apply(g.userData.curl);
}

// r：柄的半径；tilt：手掌往小指那侧斜多少；left：左手（镜像，食指和拇指在 -Y）
export function buildHand(r = 0.016, { tilt = 0, left = false } = {}) {
  const g = new THREE.Group();
  g.userData.opts = { r, tilt, left };
  g.userData.curl = 1;
  // 加载好之前先给一个大致位置的手腕点
  const wrist = new THREE.Object3D();
  wrist.position.set(r + 0.004, -0.006, 0.07);
  g.add(wrist);
  g.userData.wrist = wrist;
  g.userData.setCurl = (c) => {
    g.userData.curl = c;
    if (g.userData.apply) g.userData.apply(c);
  };
  if (tpl) populate(g); else pending.add(g);
  return g;
}
