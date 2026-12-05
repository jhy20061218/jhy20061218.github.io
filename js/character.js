// 其他玩家的人物模型：头盔、身体、四肢都是简单几何体拼的，
// 手和脚用两段式 IK（反向运动学）对准枪的握把 / 地面，所以走路、蹲下、开枪、换弹、挥刀、切枪、倒地都有动作。
// 约定：人物局部坐标 -Z 朝前，原点在两脚之间的地面上。
import * as THREE from './vendor/three.module.min.js';
import { buildGun, reloadPose, setReloadParts } from './viewmodels.js?v=20';

const GUN_SCALE = 1.25;
const UP = new THREE.Vector3(0, 1, 0);
const smooth = (t) => t * t * (3 - 2 * t);
const clamp01 = (t) => Math.max(0, Math.min(1, t));

const MAT = {
  skin: new THREE.MeshStandardMaterial({ color: 0xe0b48f, roughness: 0.75 }),
  pants: new THREE.MeshStandardMaterial({ color: 0x3d4148, roughness: 0.9 }),
  boots: new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: 0.7 }),
  vest: new THREE.MeshStandardMaterial({ color: 0x4a5040, roughness: 0.85 }),
  gear: new THREE.MeshStandardMaterial({ color: 0x25282d, roughness: 0.6, metalness: 0.2 }),
  glove: new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.85 }),
  lens: new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 0.15, metalness: 0.6 }),
  steel: new THREE.MeshStandardMaterial({ color: 0xc9d0d8, roughness: 0.25, metalness: 0.9 }),
};

function mesh(geo, mat, parent, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}

// 沿 +Y 从 0 长到 len 的胶囊（四肢的一节）
function limb(r, len, mat, parent) {
  const g = new THREE.CapsuleGeometry(r, Math.max(0.001, len - r * 2), 4, 10);
  g.translate(0, len / 2, 0);
  return mesh(g, mat, parent);
}

// 两段 IK：肩膀 S、目标 T、两节长度 a/b、弯曲方向 pole → 关节位置写进 out（同一坐标系）
const _d = new THREE.Vector3();
const _p = new THREE.Vector3();
function solveIK(S, T, a, b, pole, out) {
  _d.subVectors(T, S);
  let dist = _d.length();
  _d.divideScalar(dist || 1);
  dist = Math.min(Math.max(dist, Math.abs(a - b) + 1e-3), a + b - 1e-3);
  const x = (a * a - b * b + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, a * a - x * x));
  _p.copy(pole).addScaledVector(_d, -pole.dot(_d)).normalize();
  out.copy(S).addScaledVector(_d, x).addScaledVector(_p, h);
  return S.clone().addScaledVector(_d, dist); // 实际够到的末端
}

function aimSeg(seg, from, to) {
  seg.position.copy(from);
  _d.subVectors(to, from).normalize();
  seg.quaternion.setFromUnitVectors(UP, _d);
}

function buildKnifeProp() {
  const g = new THREE.Group();
  mesh(new THREE.BoxGeometry(0.028, 0.032, 0.12), MAT.gear, g, 0, 0, 0.03);
  mesh(new THREE.BoxGeometry(0.05, 0.012, 0.012), MAT.gear, g, 0, 0, -0.035);
  const blade = new THREE.Shape();
  blade.moveTo(0, -0.012);
  blade.lineTo(0.15, -0.012);
  blade.quadraticCurveTo(0.19, -0.006, 0.2, 0.014);
  blade.lineTo(0, 0.016);
  const bg = new THREE.ExtrudeGeometry(blade, { depth: 0.004, bevelEnabled: false });
  bg.translate(0, 0, -0.002);
  const b = mesh(bg, MAT.steel, g);
  b.rotation.y = Math.PI / 2; // 刀尖朝 -Z
  b.position.z = -0.04;
  return g;
}

export class Character {
  constructor(color) {
    this.cloth = new THREE.MeshStandardMaterial({ color, roughness: 0.75 });
    this.helmetMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.55), roughness: 0.55, metalness: 0.2 });

    this.root = new THREE.Group(); // 外面的 Remote 设置位置和朝向
    this.body = new THREE.Group(); // 倒地时整体转
    this.root.add(this.body);

    // 胯
    this.hips = new THREE.Group();
    this.body.add(this.hips);
    mesh(new THREE.BoxGeometry(0.34, 0.16, 0.22), MAT.pants, this.hips, 0, 0.02, 0);
    mesh(new THREE.BoxGeometry(0.36, 0.05, 0.24), MAT.gear, this.hips, 0, 0.1, 0); // 腰带

    // 上身
    this.torso = new THREE.Group();
    this.torso.position.y = 0.08;
    this.hips.add(this.torso);
    mesh(new THREE.CapsuleGeometry(0.17, 0.26, 4, 12), this.cloth, this.torso, 0, 0.3, 0).scale.set(1.15, 1, 0.72);
    mesh(new THREE.BoxGeometry(0.4, 0.34, 0.27), MAT.vest, this.torso, 0, 0.32, 0); // 防弹背心
    for (const x of [-0.11, 0, 0.11]) mesh(new THREE.BoxGeometry(0.08, 0.1, 0.04), MAT.vest, this.torso, x, 0.24, -0.15); // 弹匣包
    mesh(new THREE.BoxGeometry(0.3, 0.3, 0.1), MAT.gear, this.torso, 0, 0.34, 0.16); // 背包
    mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.1, 10), MAT.skin, this.torso, 0, 0.57, 0);
    // 头
    this.head = new THREE.Group();
    this.head.position.y = 0.6;
    this.torso.add(this.head);
    mesh(new THREE.SphereGeometry(0.11, 16, 12), MAT.skin, this.head, 0, 0.07, 0).scale.set(0.95, 1.08, 1);
    const helmet = mesh(new THREE.SphereGeometry(0.13, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), this.helmetMat, this.head, 0, 0.1, 0.005);
    helmet.scale.set(1, 0.95, 1.05);
    mesh(new THREE.BoxGeometry(0.2, 0.05, 0.05), MAT.gear, this.head, 0, 0.16, -0.1); // 夜视仪支架
    mesh(new THREE.BoxGeometry(0.17, 0.045, 0.03), MAT.lens, this.head, 0, 0.08, -0.105); // 护目镜
    mesh(new THREE.BoxGeometry(0.2, 0.02, 0.02), MAT.gear, this.head, 0, 0.08, -0.09);

    // 胳膊（每帧用 IK 摆）
    this.UA = 0.3;
    this.FA = 0.29;
    this.arms = [1, -1].map((side) => ({
      side,
      shoulder: new THREE.Vector3(0.21 * side, 0.52, 0),
      upper: limb(0.055, this.UA, this.cloth, this.torso),
      lower: limb(0.045, this.FA, this.cloth, this.torso),
      hand: mesh(new THREE.SphereGeometry(0.045, 10, 8), MAT.glove, this.torso),
      pad: mesh(new THREE.SphereGeometry(0.065, 10, 8), MAT.vest, this.torso), // 护肩
      elbow: new THREE.Vector3(),
      target: new THREE.Vector3(),
      pole: new THREE.Vector3(0.6 * side, -1, 0.25).normalize(),
    }));
    for (const a of this.arms) a.pad.position.copy(a.shoulder).add(new THREE.Vector3(0.02 * a.side, 0.02, 0));

    // 腿
    this.TH = 0.45;
    this.SH = 0.43;
    this.legs = [1, -1].map((side) => ({
      side,
      hip: new THREE.Vector3(0.1 * side, -0.02, 0),
      upper: limb(0.075, this.TH, MAT.pants, this.hips),
      lower: limb(0.06, this.SH, MAT.pants, this.hips),
      knee: mesh(new THREE.SphereGeometry(0.07, 8, 6), MAT.gear, this.hips), // 护膝
      boot: mesh(new THREE.BoxGeometry(0.11, 0.09, 0.25), MAT.boots, this.hips),
      kneePos: new THREE.Vector3(),
      foot: new THREE.Vector3(),
      pole: new THREE.Vector3(0.1 * side, 0.1, -1).normalize(),
    }));

    // 武器：挂在 aim 上，aim 跟着抬头低头
    this.aim = new THREE.Group();
    this.aim.position.y = 0.48;
    this.torso.add(this.aim);
    this.holder = new THREE.Group();
    this.holder.position.set(0.08, -0.04, -0.12);
    this.aim.add(this.holder);
    this.guns = {};
    this.knife = buildKnifeProp();
    this.knife.visible = false;
    this.aim.add(this.knife);

    this.phase = 0;
    this.move = 0;
    this.weapon = null;
    this.shownWeapon = null;
    this.drawAt = -1e9;
    this.fireAt = -1e9;
    this.meleeAt = -1e9;
    this.meleeHeavy = false;
    this.meleeAlt = false;
    this.deadAt = 0;
    this._w = new THREE.Vector3();
    this._t = new THREE.Vector3();
  }

  gun(id) {
    if (!this.guns[id]) {
      const vm = buildGun(id, { hands: false });
      vm.group.scale.setScalar(GUN_SCALE);
      vm.group.traverse((o) => { if (o.isMesh && o !== vm.flash) o.castShadow = true; });
      vm.group.visible = false;
      vm.gripObj = new THREE.Object3D();
      vm.gripObj.position.copy(vm.grip);
      vm.group.add(vm.gripObj);
      vm.foreObj = new THREE.Object3D();
      vm.group.add(vm.foreObj);
      this.holder.add(vm.group);
      this.guns[id] = vm;
    }
    return this.guns[id];
  }

  isKnife(w) { return w === 'knife' || w === 'knife2'; }

  // 换武器：先把旧的放下，一半时间时换模型再抬起来
  setWeapon(w, now, instant = false) {
    if (w === this.weapon) return;
    this.weapon = w;
    if (instant) this.show(w);
    else this.drawAt = now;
  }

  show(w) {
    this.shownWeapon = w;
    for (const vm of Object.values(this.guns)) vm.group.visible = false;
    this.knife.visible = this.isKnife(w);
    if (!this.isKnife(w)) this.gun(w).group.visible = true;
  }

  fire(now) { this.fireAt = now; }

  swing(now, heavy) {
    this.meleeAlt = !heavy && now - this.meleeAt < 900 ? !this.meleeAlt : false;
    this.meleeAt = now;
    this.meleeHeavy = heavy;
  }

  die(now) { this.deadAt = now; }
  revive() { this.deadAt = 0; this.body.rotation.set(0, 0, 0); this.body.position.set(0, 0, 0); }

  setFlash(on) { this.cloth.emissive.setHex(on ? 0xff2222 : 0x000000); }

  // s: { lvx, lvz（人物局部坐标的水平速度）, air, crouch(0..1), pitch, reloadT(0..1 或 null) }
  update(s, dt, now) {
    // ---- 走路相位 ----
    const speed = Math.hypot(s.lvx, s.lvz);
    const target = s.air ? 0 : clamp01(speed / 2);
    this.move += (target - this.move) * Math.min(1, dt * 10);
    const stride = Math.min(0.32, Math.max(0.08, speed * 0.065)) * (1 - 0.35 * s.crouch);
    if (!s.air) this.phase += (speed * dt * Math.PI * 2) / (4 * stride);
    const dx = speed > 0.05 ? s.lvx / speed : 0;
    const dz = speed > 0.05 ? s.lvz / speed : 0;

    // ---- 身体高度 / 前倾 ----
    const bob = 0.03 * this.move * Math.abs(Math.sin(this.phase));
    let hipH = 0.96 - 0.56 * s.crouch - bob;
    if (this.deadAt) hipH = 0.93 - 0.4 * clamp01((now - this.deadAt) / 300);
    this.hips.position.y = hipH;
    const lean = -0.32 * s.crouch - 0.1 * this.move * Math.max(0, -dz);
    this.torso.rotation.x = lean;
    this.torso.rotation.y = 0.12 * this.move * Math.sin(this.phase); // 走路时上身轻微扭动

    // ---- 切枪 ----
    let lower = 0;
    const dk = (now - this.drawAt) / 380;
    if (dk < 1) {
      if (dk >= 0.5 && this.shownWeapon !== this.weapon) this.show(this.weapon);
      lower = Math.sin(Math.PI * dk);
    } else if (this.shownWeapon !== this.weapon) {
      this.show(this.weapon);
    }
    const knife = this.isKnife(this.shownWeapon);

    // ---- 瞄准 / 后坐 ----
    const kick = Math.max(0, 1 - (now - this.fireAt) / 130);
    this.aim.rotation.set(s.pitch - lean - lower * 1.0 + kick * 0.12, 0, 0);
    this.head.rotation.x = s.pitch * 0.45 - lean * 0.5;
    this.head.rotation.y = -this.torso.rotation.y;

    // ---- 手上的东西 ----
    const W = this._w;
    const arms = this.arms;
    this.root.updateMatrixWorld(true);
    if (knife) {
      this.knifePose(now);
      this.root.updateMatrixWorld(true);
      arms[0].target.copy(this.torso.worldToLocal(this.knife.getWorldPosition(W)));
      // 左手放在胸前护着
      arms[1].target.set(-0.12, 0.3, -0.28);
    } else if (this.shownWeapon) {
      const vm = this.gun(this.shownWeapon);
      this.holder.position.set(0.08, -0.04, -0.12 + kick * 0.05);
      let r = null;
      if (s.reloadT !== null && dk >= 1) {
        r = reloadPose(vm, s.reloadT);
        this.holder.rotation.set(r.tilt * 0.25, 0, r.tilt * 0.5);
      } else {
        this.holder.rotation.set(0, 0, 0);
      }
      setReloadParts(vm, r);
      vm.foreObj.position.copy(r && r.hand ? r.hand : vm.fore);
      if (vm.flash) {
        vm.flash.visible = now - this.fireAt < 50;
        vm.flash.rotation.z = Math.random() * Math.PI;
      }
      this.root.updateMatrixWorld(true);
      arms[0].target.copy(this.torso.worldToLocal(vm.gripObj.getWorldPosition(W)));
      arms[1].target.copy(this.torso.worldToLocal(vm.foreObj.getWorldPosition(W)));
    }
    for (const a of arms) {
      const end = solveIK(a.shoulder, a.target, this.UA, this.FA, a.pole, a.elbow);
      aimSeg(a.upper, a.shoulder, a.elbow);
      aimSeg(a.lower, a.elbow, end);
      a.hand.position.copy(end);
    }

    // ---- 腿 ----
    for (const L of this.legs) {
      const ph = this.phase + (L.side > 0 ? 0 : Math.PI);
      const swing = Math.sin(ph) * stride * this.move;
      const lift = Math.max(0, Math.cos(ph)) * 0.13 * this.move;
      let fx = 0.11 * L.side + 0.05 * s.crouch * L.side + dx * swing;
      let fz = dz * swing + (L.side > 0 ? 0.12 : -0.16) * s.crouch;
      let fy = 0.08 + lift;
      if (s.air) { fy = 0.3 + (L.side > 0 ? 0.08 : 0); fz += L.side > 0 ? -0.12 : 0.1; }
      if (this.deadAt) { fy = 0.08; fz = L.side > 0 ? -0.1 : 0.05; }
      // 地面坐标 → 胯坐标
      L.foot.set(fx, fy - hipH, fz);
      const end = solveIK(L.hip, L.foot, this.TH, this.SH, L.pole, L.kneePos);
      aimSeg(L.upper, L.hip, L.kneePos);
      aimSeg(L.lower, L.kneePos, end);
      L.knee.position.copy(L.kneePos).add(this._t.set(0, 0, -0.03));
      L.boot.position.set(end.x, end.y - 0.035, end.z - 0.05);
    }

    // ---- 倒地 ----
    if (this.deadAt) {
      const k = smooth(clamp01((now - this.deadAt - 120) / 650));
      this.body.rotation.x = k * Math.PI * 0.47;
      this.body.position.z = k * 0.25;
      this.body.position.y = -k * 0.05;
    }
  }

  // 刀的位置（aim 局部坐标）：平时握在右前方，轻击从右上斜劈到左下，重击后拉再前刺
  knifePose(now) {
    const K = this.knife;
    const dur = this.meleeHeavy ? 650 : 380;
    const t = (now - this.meleeAt) / dur;
    let x = 0.2, y = -0.2, z = -0.32, rx = 0.3, ry = 0, rz = 0;
    if (t < 1) {
      if (this.meleeHeavy) {
        const back = t < 0.3 ? smooth(t / 0.3) : 1 - smooth(clamp01((t - 0.3) / 0.12));
        const thrust = t < 0.3 ? 0 : t < 0.42 ? smooth((t - 0.3) / 0.12) : 1 - smooth((t - 0.6) / 0.4);
        z += back * 0.16 - Math.max(0, thrust) * 0.3;
        x -= Math.max(0, thrust) * 0.12;
        y += back * 0.05;
      } else {
        const a = t < 0.2 ? smooth(t / 0.2) : 1;
        const b = t < 0.2 ? 0 : t < 0.5 ? smooth((t - 0.2) / 0.3) : 1;
        const back = t > 0.55 ? smooth((t - 0.55) / 0.45) : 0;
        const dir = this.meleeAlt ? -1 : 1;
        const sx = dir > 0 ? 0.32 : -0.15;
        const ex = dir > 0 ? -0.15 : 0.32;
        const px = sx + (ex - sx) * b;
        const py = 0.08 - 0.3 * b;
        x = x + (px - x) * a * (1 - back);
        y = y + (py - y) * a * (1 - back);
        z -= 0.12 * a * (1 - back);
        ry = dir * (0.8 - 1.8 * b) * a * (1 - back);
        rz = dir * 0.6 * a * (1 - back);
      }
    }
    K.position.set(x, y, z);
    K.rotation.set(rx, ry, rz);
  }

  dispose() {
    this.root.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    this.cloth.dispose();
    this.helmetMat.dispose();
  }
}
