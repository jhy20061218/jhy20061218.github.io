import * as THREE from './vendor/three.module.min.js';
import { BOXES, ARENA, rayBox, rayMap } from './map.js?v=5';
import * as sfx from './audio.js?v=5';

// ---------- 配置 ----------
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const SERVER = LOCAL ? `ws://${location.hostname}:8787` : 'wss://fps.jhy20061218.workers.dev';

const EYE = 1.6;
const HALF_W = 0.35;
const HEIGHT = 1.8;
const WALK = 6.0;
const QUIET = 3.0; // 按住 Shift 静步：慢、没有脚步声
const STEP_SPEED = 4.0; // 水平速度超过这个才会发出脚步声
const STEP_LEN = 2.1; // 每走多少米响一步
const STEP_RANGE = 38; // 脚步声能传多远（米）
// 移动手感（类似 CS 的地面摩擦 + 加速度模型）：
// 松开按键靠摩擦慢慢停（约 0.5 秒），按反方向键可以快速急停（约 0.1 秒）
const GROUND_ACCEL = 6.5; // 加速度 = 它 × 目标速度（每秒）
const FRICTION = 4.0;
const STOP_SPEED = 2.0; // 低于这个速度时按固定减速度刹停，避免无限滑行
const AIR_ACCEL = 4; // 空中加速度（A/D + 甩鼠标可以空中转向）
const AIR_WISH_CAP = 1.2;
const AIR_TURN = 2.6; // 空中按住方向键时，速度方向向按键方向转动的角速度（弧度/秒）
const ADS_FOV = 38;
const HIP_FOV = 78;
const ADS_SPEED = 0.8; // 开镜时移动速度倍率
const GRAVITY = 22;
const JUMP_V = 7.6;
const MAG = 30;
const FIRE_MS = 115;
const RELOAD_MS = 1500;
const SEND_MS = 1000 / 15;
const INTERP_MS = 100;
const MAX_RANGE = 200;

const $ = (id) => document.getElementById(id);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* 隐私模式等 */ } },
};

// ---------- 渲染 ----------
let renderer;
let noWebGL = false;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
} catch (err) {
  // 没有 WebGL：显示提示；本地开发时用空渲染器，方便在无显卡环境里测试联机逻辑
  noWebGL = true;
  const canvas = document.createElement('canvas');
  const noop = () => {};
  renderer = {
    domElement: canvas, shadowMap: {}, capabilities: { getMaxAnisotropy: () => 1 },
    setPixelRatio: noop, setSize: noop, clear: noop, clearDepth: noop, render: noop,
  };
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.autoClear = false;
$('view').appendChild(renderer.domElement);

const SKY = 0x9cc4ec;
const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 45, 120);

const camera = new THREE.PerspectiveCamera(78, window.innerWidth / window.innerHeight, 0.05, 300);
camera.rotation.order = 'YXZ';

scene.add(new THREE.HemisphereLight(0xe4f0ff, 0x52603f, 1.0));
const sun = new THREE.DirectionalLight(0xffffff, 1.7);
sun.position.set(28, 50, 18);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 140 });
sun.shadow.bias = -0.0005;
scene.add(sun);

function canvasTex(size, draw, repeat = 1) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}

const floorTex = canvasTex(256, (g, s) => {
  g.fillStyle = '#6b7380';
  g.fillRect(0, 0, s, s);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${Math.random() * 0.05})`;
    g.fillRect(Math.random() * s, Math.random() * s, 3, 3);
  }
  g.strokeStyle = 'rgba(255,255,255,0.18)';
  g.lineWidth = 3;
  g.strokeRect(0, 0, s, s);
  g.strokeStyle = 'rgba(255,255,255,0.07)';
  g.lineWidth = 1;
  g.strokeRect(s / 2, 0, 0.01, s);
  g.strokeRect(0, s / 2, s, 0.01);
}, ARENA / 2);

const crateTex = canvasTex(128, (g, s) => {
  g.fillStyle = '#b37a3e';
  g.fillRect(0, 0, s, s);
  for (let y = 0; y < s; y += 16) {
    g.fillStyle = `rgba(0,0,0,${0.05 + Math.random() * 0.08})`;
    g.fillRect(0, y, s, 15);
  }
  g.strokeStyle = '#6e4520';
  g.lineWidth = 12;
  g.strokeRect(6, 6, s - 12, s - 12);
  g.beginPath();
  g.moveTo(10, 10);
  g.lineTo(s - 10, s - 10);
  g.stroke();
});

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(ARENA * 2, ARENA * 2),
  new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.95 }),
);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const MATS = {
  wall: new THREE.MeshStandardMaterial({ color: 0x3d4656, roughness: 0.9 }),
  platform: new THREE.MeshStandardMaterial({ color: 0xe8e3d9, roughness: 0.8 }),
  cover: new THREE.MeshStandardMaterial({ color: 0x4f86c6, roughness: 0.7 }),
  pillar: new THREE.MeshStandardMaterial({ color: 0xd95d39, roughness: 0.7 }),
  crate: new THREE.MeshStandardMaterial({ map: crateTex, roughness: 0.85 }),
};
const edgeMat = new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28 });

for (const bx of BOXES) {
  const w = bx.max[0] - bx.min[0];
  const h = bx.max[1] - bx.min[1];
  const d = bx.max[2] - bx.min[2];
  const geo = new THREE.BoxGeometry(w, h, d);
  const mesh = new THREE.Mesh(geo, MATS[bx.kind]);
  mesh.position.set((bx.min[0] + bx.max[0]) / 2, (bx.min[1] + bx.max[1]) / 2, (bx.min[2] + bx.max[2]) / 2);
  mesh.castShadow = bx.kind !== 'wall';
  mesh.receiveShadow = true;
  mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat));
  scene.add(mesh);
}

// ---------- 第一人称枪模（单独一个场景渲染，避免穿墙） ----------
const gunScene = new THREE.Scene();
const gunCamera = new THREE.PerspectiveCamera(60, camera.aspect, 0.01, 10);
gunScene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.4));
const gunSun = new THREE.DirectionalLight(0xffffff, 1.2);
gunSun.position.set(1, 2, 1);
gunScene.add(gunSun);

const gun = new THREE.Group();
{
  const dark = new THREE.MeshStandardMaterial({ color: 0x262a31, roughness: 0.5, metalness: 0.4 });
  const accent = new THREE.MeshStandardMaterial({ color: 0xffd23f, roughness: 0.6 });
  const part = (w, h, d, x, y, z, m = dark) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    gun.add(mesh);
  };
  part(0.07, 0.09, 0.42, 0, 0, 0);
  part(0.035, 0.035, 0.22, 0, 0.015, -0.3);
  part(0.06, 0.12, 0.05, 0, -0.09, 0.08);
  part(0.05, 0.1, 0.06, 0, -0.08, -0.08, accent);
  part(0.02, 0.03, 0.05, 0, 0.06, -0.12);
}
const GUN_REST = new THREE.Vector3(0.2, -0.2, -0.45);
gun.position.copy(GUN_REST);
gunScene.add(gun);

const flash = new THREE.Mesh(
  new THREE.PlaneGeometry(0.16, 0.16),
  new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }),
);
flash.position.set(0, 0.015, -0.45);
flash.visible = false;
gun.add(flash);

// 红点瞄具：开镜时红点正好落在屏幕中心
const GUN_ADS = new THREE.Vector3(0, -0.083, -0.3);
{
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x1b1e24, roughness: 0.4, metalness: 0.5 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.004, 8, 24), frameMat);
  ring.position.set(0, 0.083, -0.06);
  gun.add(ring);
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.02, 0.04), frameMat);
  base.position.set(0, 0.055, -0.06);
  gun.add(base);
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.0022, 12), new THREE.MeshBasicMaterial({ color: 0xff2a2a }));
  dot.position.set(0, 0.083, -0.062);
  gun.add(dot);
}

// ---------- 其他玩家 ----------
const remotes = new Map(); // id -> Remote
const info = new Map(); // id -> { name, color, k, d, alive }

function nameTag(name, color) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d');
  g.font = 'bold 30px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 6;
  g.strokeStyle = 'rgba(0,0,0,0.75)';
  g.strokeText(name, 128, 34);
  g.fillStyle = color;
  g.fillText(name, 128, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false }));
  sprite.scale.set(1.6, 0.4, 1);
  sprite.position.y = 2.25;
  return sprite;
}

class Remote {
  constructor(p) {
    this.id = p.id;
    this.group = new THREE.Group();
    this.bodyMat = new THREE.MeshStandardMaterial({ color: p.color, roughness: 0.6 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xf1c9a5, roughness: 0.8 });
    const black = new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.4 });

    const add = (geo, mat, x, y, z, parent = this.group) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      parent.add(m);
      return m;
    };
    add(new THREE.BoxGeometry(0.22, 0.75, 0.24), black, -0.14, 0.375, 0);
    add(new THREE.BoxGeometry(0.22, 0.75, 0.24), black, 0.14, 0.375, 0);
    add(new THREE.BoxGeometry(0.62, 0.68, 0.36), this.bodyMat, 0, 1.08, 0);
    this.head = new THREE.Group();
    this.head.position.y = 1.62;
    this.group.add(this.head);
    add(new THREE.BoxGeometry(0.42, 0.42, 0.42), skin, 0, 0, 0, this.head);
    add(new THREE.BoxGeometry(0.44, 0.1, 0.06), black, 0, 0.04, -0.2, this.head);
    this.arm = new THREE.Group();
    this.arm.position.set(0.22, 1.3, -0.1);
    this.group.add(this.arm);
    add(new THREE.BoxGeometry(0.08, 0.1, 0.6), black, 0, 0, -0.3, this.arm);

    this.group.add(nameTag(p.name, p.color));
    scene.add(this.group);

    this.buf = [];
    this.pos = new THREE.Vector3(...p.p);
    this.yaw = p.r ? p.r[0] : 0;
    this.pitch = 0;
    this.flashUntil = 0;
    this.lastPos = this.pos.clone();
    this.stepDist = 0;
    this.setAlive(p.alive);
    this.group.position.copy(this.pos);
  }

  push(t, x, y, z, yaw, pitch) {
    this.buf.push({ t, x, y, z, yaw, pitch });
    if (this.buf.length > 30) this.buf.shift();
  }

  teleport(p) {
    this.buf.length = 0;
    this.pos.set(p[0], p[1], p[2]);
    this.lastPos.copy(this.pos);
    this.stepDist = 0;
  }

  setAlive(alive) {
    this.alive = alive;
    this.group.visible = alive;
  }

  update(rt, now, dt) {
    const b = this.buf;
    if (b.length) {
      while (b.length > 2 && b[1].t <= rt) b.shift();
      const a = b[0];
      const c = b[1];
      if (c && rt >= a.t) {
        const k = Math.min(1, (rt - a.t) / Math.max(1, c.t - a.t));
        this.pos.set(a.x + (c.x - a.x) * k, a.y + (c.y - a.y) * k, a.z + (c.z - a.z) * k);
        let dy = c.yaw - a.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        this.yaw = a.yaw + dy * k;
        this.pitch = a.pitch + (c.pitch - a.pitch) * k;
      } else {
        this.pos.set(a.x, a.y, a.z);
        this.yaw = a.yaw;
        this.pitch = a.pitch;
      }
    }
    this.footsteps(dt);
    this.group.position.copy(this.pos);
    this.group.rotation.y = this.yaw;
    this.head.rotation.x = this.pitch;
    this.arm.rotation.x = this.pitch;
    this.bodyMat.emissive.setHex(now < this.flashUntil ? 0xff2222 : 0x000000);
  }

  // 根据插值后的移动速度判断这个玩家是不是在正常走（静步不响）
  footsteps(dt) {
    const dx = this.pos.x - this.lastPos.x;
    const dz = this.pos.z - this.lastPos.z;
    const dy = this.pos.y - this.lastPos.y;
    this.lastPos.copy(this.pos);
    const d = Math.hypot(dx, dz);
    if (!this.alive || dt <= 0 || d > 2) return; // 复活/瞬移时跳过
    if (d / dt > STEP_SPEED && Math.abs(dy) < 0.005) {
      this.stepDist += d;
      if (this.stepDist >= STEP_LEN) {
        this.stepDist = 0;
        const s = spatial(this.pos, STEP_RANGE);
        if (s.vol > 0) sfx.step(s.vol * 0.6, s.pan, 1 - s.vol);
      }
    } else if (d / dt < 1) {
      this.stepDist = Math.min(this.stepDist, STEP_LEN * 0.6);
    }
  }

  // 命中盒：返回 { t, head } 或 null
  ray(o, d, maxDist) {
    const p = this.pos;
    const th = rayBox(o, d, [p.x - 0.25, p.y + 1.4, p.z - 0.25], [p.x + 0.25, p.y + 1.86, p.z + 0.25], maxDist);
    const tb = rayBox(o, d, [p.x - 0.35, p.y, p.z - 0.35], [p.x + 0.35, p.y + 1.4, p.z + 0.35], maxDist);
    if (th === null && tb === null) return null;
    if (tb === null || (th !== null && th <= tb)) return { t: th, head: true };
    return { t: tb, head: false };
  }

  dispose() {
    scene.remove(this.group);
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        if (o.material.map) o.material.map.dispose();
        o.material.dispose();
      }
    });
  }
}

// ---------- 特效：弹道线 / 击中火花 ----------
const effects = [];
const tracerMat = new THREE.LineBasicMaterial({ color: 0xffe9a8, transparent: true, opacity: 0.9 });
const sparkGeo = new THREE.BoxGeometry(0.08, 0.08, 0.08);

function tracer(from, to) {
  const geo = new THREE.BufferGeometry().setFromPoints([from, to]);
  const mat = tracerMat.clone();
  const line = new THREE.Line(geo, mat);
  scene.add(line);
  effects.push({ obj: line, born: performance.now(), life: 90, mat });
}

function spark(at, color = 0xfff1b0) {
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true });
  const m = new THREE.Mesh(sparkGeo, mat);
  m.position.copy(at);
  scene.add(m);
  effects.push({ obj: m, born: performance.now(), life: 180, mat, grow: true });
}

function updateEffects(now) {
  for (let i = effects.length - 1; i >= 0; i--) {
    const e = effects[i];
    const k = (now - e.born) / e.life;
    if (k >= 1) {
      scene.remove(e.obj);
      e.obj.geometry !== sparkGeo && e.obj.geometry.dispose();
      e.mat.dispose();
      effects.splice(i, 1);
    } else {
      e.mat.opacity = 1 - k;
      if (e.grow) e.obj.scale.setScalar(1 + k * 1.5);
    }
  }
}

// ---------- 本地玩家 ----------
const me = {
  id: 0,
  pos: new THREE.Vector3(0, 0, 20),
  vel: new THREE.Vector3(),
  yaw: 0,
  pitch: 0,
  onGround: false,
  alive: false,
  hp: 100,
  ammo: MAG,
  reloadUntil: 0,
  lastFire: 0,
  bloom: 0,
  kick: 0,
  recoil: 0, // 尚未回落的后坐力抬枪量
  stepDist: 0,
  adsHeld: false,
  ads: 0, // 0 = 腰射，1 = 完全开镜
};

const keys = new Set();
let mouseDown = false;
let locked = false;
let inGame = false;
let chatOpen = false;
let intermission = false;
let target = 20;
let ws = null;
let roomCode = '';
let sens = Number(store.get('fps.sens')) || 1;

function collides() {
  const x0 = me.pos.x - HALF_W;
  const x1 = me.pos.x + HALF_W;
  const y0 = me.pos.y;
  const y1 = me.pos.y + HEIGHT;
  const z0 = me.pos.z - HALF_W;
  const z1 = me.pos.z + HALF_W;
  const hits = [];
  for (const b of BOXES) {
    if (x1 > b.min[0] && x0 < b.max[0] && y1 > b.min[1] && y0 < b.max[1] - 1e-4 && z1 > b.min[2] && z0 < b.max[2]) hits.push(b);
  }
  return hits;
}

function moveAxis(axis, delta) {
  if (delta === 0) return;
  const i = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
  me.pos[axis] += delta;
  for (const b of collides()) {
    if (i === 1) {
      if (delta > 0) me.pos.y = b.min[1] - HEIGHT - 1e-4;
      else { me.pos.y = b.max[1]; me.onGround = true; }
    } else if (delta > 0) {
      me.pos[axis] = b.min[i] - HALF_W - 1e-4;
    } else {
      me.pos[axis] = b.max[i] + HALF_W + 1e-4;
    }
    me.vel[axis] = 0;
  }
}

function physics(dt) {
  const canMove = me.alive && locked && !chatOpen;
  let fx = 0;
  let fz = 0;
  if (canMove) {
    if (keys.has('KeyW')) fz -= 1;
    if (keys.has('KeyS')) fz += 1;
    if (keys.has('KeyA')) fx -= 1;
    if (keys.has('KeyD')) fx += 1;
  }
  const len = Math.hypot(fx, fz) || 1;
  fx /= len;
  fz /= len;
  const sin = Math.sin(me.yaw);
  const cos = Math.cos(me.yaw);
  const wx = fx * cos + fz * sin;
  const wz = -fx * sin + fz * cos;
  const moving = fx !== 0 || fz !== 0;
  let speed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? QUIET : WALK;
  if (me.ads > 0.5) speed *= ADS_SPEED;

  if (me.onGround) {
    // 摩擦：速度越快减得越多；低速时按 STOP_SPEED 刹停
    const v = Math.hypot(me.vel.x, me.vel.z);
    if (v > 0) {
      const drop = Math.max(v, STOP_SPEED) * FRICTION * dt;
      const k = Math.max(0, v - drop) / v;
      me.vel.x *= k;
      me.vel.z *= k;
    }
    if (moving) accelerate(wx, wz, speed, GROUND_ACCEL * speed, dt);
  } else if (moving) {
    // 空中：先把速度方向往按键方向转一点（直观的转向），再做 CS 式空中加速（可空中扫射转向）
    const v = Math.hypot(me.vel.x, me.vel.z);
    if (v > 0.5) {
      const cur = Math.atan2(me.vel.z, me.vel.x);
      let diff = Math.atan2(wz, wx) - cur;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      if (Math.abs(diff) < 1.75) {
        const turn = Math.sign(diff) * Math.min(Math.abs(diff), AIR_TURN * dt);
        me.vel.x = Math.cos(cur + turn) * v;
        me.vel.z = Math.sin(cur + turn) * v;
      }
    }
    accelerate(wx, wz, Math.min(speed, AIR_WISH_CAP), AIR_ACCEL * speed, dt);
    // 防止连跳越跳越快
    const cap = WALK * 1.05;
    const nv = Math.hypot(me.vel.x, me.vel.z);
    if (nv > cap) {
      me.vel.x *= cap / nv;
      me.vel.z *= cap / nv;
    }
  }

  if (canMove && me.onGround && keys.has('Space')) {
    me.vel.y = JUMP_V;
  }
  me.vel.y -= GRAVITY * dt;

  const wasGround = me.onGround;
  const fallV = me.vel.y;
  me.onGround = false;
  moveAxis('x', me.vel.x * dt);
  moveAxis('z', me.vel.z * dt);
  moveAxis('y', me.vel.y * dt);
  if (me.pos.y <= 0) {
    me.pos.y = 0;
    me.vel.y = 0;
    me.onGround = true;
  }
  const lim = ARENA - HALF_W;
  me.pos.x = Math.max(-lim, Math.min(lim, me.pos.x));
  me.pos.z = Math.max(-lim, Math.min(lim, me.pos.z));

  // 自己的脚步声 / 落地声
  if (!me.alive) return;
  if (me.onGround && !wasGround && fallV < -6) {
    sfx.step(0.55, 0);
    me.stepDist = 0;
  }
  const horiz = Math.hypot(me.vel.x, me.vel.z);
  if (me.onGround && horiz > STEP_SPEED) {
    me.stepDist += horiz * dt;
    if (me.stepDist >= STEP_LEN) {
      me.stepDist = 0;
      sfx.step(0.42, 0);
    }
  } else if (horiz < 1) {
    me.stepDist = Math.min(me.stepDist, STEP_LEN * 0.6);
  }
}

// 沿 (wx, wz) 方向加速，直到该方向上的速度达到 wishSpeed
function accelerate(wx, wz, wishSpeed, accel, dt) {
  const cur = me.vel.x * wx + me.vel.z * wz;
  const add = wishSpeed - cur;
  if (add <= 0) return;
  const a = Math.min(accel * dt, add);
  me.vel.x += a * wx;
  me.vel.z += a * wz;
}

// 当前弹道散布（弧度）：移动越快越不准，空中最不准，开镜更准
function currentSpread() {
  const horiz = Math.hypot(me.vel.x, me.vel.z);
  const moveK = Math.max(0, Math.min(1, (horiz - 1.0) / (WALK - 1.0)));
  let s = 0.002 + me.bloom + moveK * 0.075 + (me.onGround ? 0 : 0.12);
  s = s * (1 - me.ads * 0.55) + (1 - me.ads) * 0.004;
  return s;
}

// 声源相对自己的音量（按距离衰减）和左右声道
function spatial(pos, range) {
  const rel = tmpS.copy(pos).sub(camera.position);
  rel.y = 0;
  const dist = rel.length();
  const vol = Math.max(0, 1 - dist / range);
  const pan = dist > 0.1 ? (rel.x * Math.cos(me.yaw) - rel.z * Math.sin(me.yaw)) / dist * 0.8 : 0;
  return { vol, pan };
}
const tmpS = new THREE.Vector3();

// ---------- 射击 ----------
const tmpV = new THREE.Vector3();

function tryFire(now) {
  if (!me.alive || !locked || chatOpen || intermission) return;
  if (now < me.reloadUntil) return;
  if (now - me.lastFire < FIRE_MS) return;
  if (me.ammo <= 0) {
    me.lastFire = now;
    sfx.empty();
    startReload(now);
    return;
  }
  me.lastFire = now;
  me.ammo--;

  const spread = currentSpread();
  me.bloom = Math.min(0.035, me.bloom + 0.0045);

  // 在散布圆内随机取一点（偏向中心），每一枪都不一样
  const ang = Math.random() * Math.PI * 2;
  const rad = spread * Math.random();
  const dir = new THREE.Vector3(Math.cos(ang) * rad, Math.sin(ang) * rad, -1)
    .normalize().applyQuaternion(camera.quaternion);
  const o = camera.position.clone();
  const oa = [o.x, o.y, o.z];
  const da = [dir.x, dir.y, dir.z];

  let best = rayMap(oa, da, MAX_RANGE);
  let hitId = null;
  let head = false;
  for (const r of remotes.values()) {
    if (!r.alive) continue;
    const h = r.ray(oa, da, best);
    if (h && h.t < best) {
      best = h.t;
      hitId = r.id;
      head = h.head;
    }
  }
  const end = o.clone().addScaledVector(dir, best);
  send({ t: 'f', o: oa.map(r3), e: [end.x, end.y, end.z].map(r3), hit: hitId, hs: head });

  // 视觉 / 听觉反馈
  const muzzle = camera.localToWorld(tmpV.set(0.2 * (1 - me.ads), -0.17 + 0.11 * me.ads, -0.9)).clone();
  tracer(muzzle, end);
  if (hitId) {
    spark(end, 0xff3b3b);
    remotes.get(hitId).flashUntil = now + 90;
    showHitmarker(head);
    sfx.hit(head);
  } else if (best < MAX_RANGE) {
    spark(end);
  }
  flash.visible = true;
  flash.rotation.z = Math.random() * Math.PI;
  me.kick = 1;
  const kickUp = 0.009 + Math.random() * 0.005;
  me.pitch = Math.min(1.55, me.pitch + kickUp);
  me.recoil += kickUp;
  me.yaw += (Math.random() - 0.5) * 0.008;
  sfx.shot(0.8);
  updateAmmo();
  if (me.ammo === 0) startReload(now + 150);
}

function startReload(now) {
  if (me.ammo === MAG || now < me.reloadUntil || !me.alive) return;
  me.reloadUntil = now + RELOAD_MS;
  sfx.reload();
}

// ---------- HUD ----------
let hitTimer = 0;
function showHitmarker(head) {
  const el = $('hitmarker');
  el.classList.remove('show', 'head');
  void el.offsetWidth;
  el.classList.add('show');
  if (head) el.classList.add('head');
  clearTimeout(hitTimer);
  hitTimer = setTimeout(() => el.classList.remove('show', 'head'), 260);
}

function updateHp() {
  $('hp').textContent = Math.max(0, me.hp);
  $('hp').classList.toggle('low', me.hp <= 30);
}

function updateAmmo() {
  $('ammo').textContent = me.ammo;
  $('ammo').classList.toggle('empty', me.ammo === 0);
}

let centerTimer = 0;
function setCenter(text, ms = 0, sub = '') {
  const el = $('center');
  el.textContent = text;
  if (sub) {
    const s = document.createElement('small');
    s.textContent = sub;
    el.appendChild(s);
  }
  clearTimeout(centerTimer);
  if (ms) centerTimer = setTimeout(() => { el.textContent = ''; }, ms);
}

function nameSpan(id) {
  const p = info.get(id);
  const s = document.createElement('span');
  s.textContent = p ? p.name : '?';
  s.style.color = p ? p.color : '#fff';
  s.style.fontWeight = '700';
  return s;
}

function feed(...parts) {
  const el = document.createElement('div');
  let mine = false;
  for (const part of parts) {
    if (typeof part === 'number') {
      if (part === me.id) mine = true;
      el.appendChild(nameSpan(part));
    } else {
      el.appendChild(document.createTextNode(part));
    }
  }
  if (mine) el.classList.add('me');
  const box = $('killfeed');
  box.prepend(el);
  while (box.children.length > 6) box.lastChild.remove();
  setTimeout(() => el.remove(), 5200);
}

function chatLine(id, text) {
  const el = document.createElement('div');
  el.appendChild(nameSpan(id));
  el.appendChild(document.createTextNode('：' + text));
  const box = $('chatlog');
  box.appendChild(el);
  while (box.children.length > 8) box.firstChild.remove();
  setTimeout(() => el.remove(), 9200);
}

function renderScores() {
  const rows = [...info.entries()].sort((a, b) => b[1].k - a[1].k || a[1].d - b[1].d);
  const tbody = $('scores');
  tbody.textContent = '';
  for (const [id, p] of rows) {
    const tr = document.createElement('tr');
    if (id === me.id) tr.className = 'me';
    const td = document.createElement('td');
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = p.color;
    td.append(dot, p.name + (id === me.id ? '（你）' : ''));
    const k = document.createElement('td');
    k.textContent = p.k;
    const d = document.createElement('td');
    d.textContent = p.d;
    tr.append(td, k, d);
    tbody.appendChild(tr);
  }
  const top = rows[0];
  $('lead').textContent = top && top[1].k > 0 ? `领先：${top[1].name}  ${top[1].k} / ${target}` : `先到 ${target} 杀获胜`;
}

let vignetteTimer = 0;
function hurtFlash() {
  const v = $('vignette');
  v.style.transition = 'none';
  v.style.opacity = '1';
  void v.offsetWidth;
  v.style.transition = 'opacity 0.5s';
  clearTimeout(vignetteTimer);
  vignetteTimer = setTimeout(() => { v.style.opacity = me.hp <= 30 && me.alive ? '0.45' : '0'; }, 80);
}

// ---------- 网络 ----------
function send(msg) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function connect(room, name) {
  if (ws) ws.close();
  const sock = new WebSocket(`${SERVER}/room/${encodeURIComponent(room)}`);
  ws = sock;
  let welcomed = false;
  setStatus('连接中…');
  $('play').disabled = true;

  sock.addEventListener('open', () => send({ t: 'join', name }));
  sock.addEventListener('message', (ev) => {
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }
    if (m.t === 'welcome') welcomed = true;
    onMessage(m);
  });
  sock.addEventListener('close', () => {
    if (ws !== sock) return;
    ws = null;
    $('play').disabled = false;
    if (inGame) {
      leaveGame();
      setStatus('与服务器的连接断开了，请重新进入。', true);
    } else if (!welcomed && !$('status').classList.contains('warn')) {
      setStatus('连不上服务器，稍后再试。', true);
    }
  });
}

function onMessage(m) {
  const now = performance.now();
  switch (m.t) {
    case 'welcome': {
      me.id = m.id;
      target = m.target;
      intermission = !!m.intermission;
      for (const p of m.players) {
        info.set(p.id, { name: p.name, color: p.color, k: p.k, d: p.d });
        if (p.id !== me.id) remotes.set(p.id, new Remote(p));
      }
      spawnSelf(m.spawn, m.spawn[3]);
      enterGame();
      break;
    }
    case 'join':
      info.set(m.player.id, { name: m.player.name, color: m.player.color, k: 0, d: 0 });
      remotes.set(m.player.id, new Remote(m.player));
      feed(m.player.id, ' 加入了');
      renderScores();
      break;
    case 'leave': {
      feed(m.id, ' 离开了');
      const r = remotes.get(m.id);
      if (r) r.dispose();
      remotes.delete(m.id);
      info.delete(m.id);
      renderScores();
      break;
    }
    case 'snap':
      for (const [id, x, y, z, yaw, pitch] of m.ps) {
        const r = remotes.get(id);
        if (r) r.push(now, x, y, z, yaw, pitch);
      }
      break;
    case 'shot': {
      const r = remotes.get(m.id);
      const from = r ? r.pos.clone().add(new THREE.Vector3(0, 1.3, 0)) : new THREE.Vector3(...m.o);
      const to = new THREE.Vector3(...m.e);
      tracer(from, to);
      const s = spatial(from, 70);
      sfx.shot(Math.max(0.06, s.vol) * 0.7, s.pan);
      break;
    }
    case 'dmg':
      if (m.id === me.id) {
        me.hp = m.hp;
        updateHp();
        hurtFlash();
        sfx.hurt();
      } else {
        const r = remotes.get(m.id);
        if (r) r.flashUntil = now + 120;
      }
      break;
    case 'kill': {
      const k = info.get(m.k);
      const v = info.get(m.v);
      if (k) k.k = m.kk;
      if (v) v.d = m.vd;
      feed(m.k, m.hs ? ' 爆头击杀 ' : ' 击杀 ', m.v);
      if (m.v === me.id) {
        me.alive = false;
        me.hp = 0;
        updateHp();
        hurtFlash();
        mouseDown = false;
        setCenter(`你被 ${k ? k.name : '?'} 击杀了`, 0, '3 秒后复活');
      } else {
        const r = remotes.get(m.v);
        if (r) r.setAlive(false);
      }
      if (m.k === me.id) {
        sfx.kill();
        if (m.v !== me.id) setCenter(`击杀 ${v ? v.name : ''}${m.hs ? '（爆头）' : ''}`, 1500);
      }
      renderScores();
      break;
    }
    case 'spawn':
      if (m.id === me.id) {
        spawnSelf(m.p, m.yaw);
        setCenter('');
      } else {
        const r = remotes.get(m.id);
        if (r) {
          r.teleport(m.p);
          r.setAlive(true);
        }
      }
      break;
    case 'win': {
      intermission = true;
      mouseDown = false;
      for (const [id, k, d] of m.scores) {
        const p = info.get(id);
        if (p) { p.k = k; p.d = d; }
      }
      renderScores();
      const w = info.get(m.id);
      setCenter(m.id === me.id ? '你赢了！' : `${w ? w.name : '?'} 获胜！`, m.ms, `${Math.round(m.ms / 1000)} 秒后开始下一局`);
      $('scoreboard').hidden = false;
      break;
    }
    case 'reset':
      intermission = false;
      for (const p of info.values()) { p.k = 0; p.d = 0; }
      $('scoreboard').hidden = !keys.has('Tab');
      renderScores();
      break;
    case 'chat':
      chatLine(m.id, m.text);
      break;
    case 'pong':
      $('ping').textContent = `${Math.round(performance.now() - m.c)} ms`;
      break;
    case 'full':
      setStatus('这个房间满了（最多 8 人），换个房间码吧。', true);
      break;
  }
}

function spawnSelf(p, yaw) {
  me.recoil = 0;
  me.pos.set(p[0], p[1], p[2]);
  me.vel.set(0, 0, 0);
  me.yaw = yaw;
  me.pitch = 0;
  me.hp = 100;
  me.ammo = MAG;
  me.reloadUntil = 0;
  me.alive = true;
  updateHp();
  updateAmmo();
  $('vignette').style.opacity = '0';
}

// ---------- 菜单 / 流程 ----------
function setStatus(text, warn = false) {
  $('status').textContent = text;
  $('status').classList.toggle('warn', warn);
}

function randomRoom() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 4; i++) s += A[Math.floor(Math.random() * A.length)];
  return s;
}

function cleanRoom(s) {
  return s.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
}

function updateShare() {
  const room = cleanRoom($('room').value);
  const link = $('share-link');
  if (!room) { $('share').hidden = true; return; }
  const url = `${location.origin}${location.pathname}#${room}`;
  link.textContent = url;
  link.href = url;
  $('share').hidden = false;
}

function enterGame() {
  inGame = true;
  setStatus('');
  $('play').disabled = false;
  $('menu').hidden = true;
  $('hud').hidden = false;
  $('room-label').textContent = `房间 ${roomCode}`;
  $('pause-room').textContent = roomCode;
  renderScores();
  if (!locked) $('pause').hidden = false;
}

function leaveGame() {
  inGame = false;
  me.alive = false;
  const sock = ws;
  ws = null;
  if (sock) sock.close();
  $('play').disabled = false;
  for (const r of remotes.values()) r.dispose();
  remotes.clear();
  info.clear();
  intermission = false;
  $('hud').hidden = true;
  $('pause').hidden = true;
  $('menu').hidden = false;
  $('scoreboard').hidden = true;
  $('killfeed').textContent = '';
  $('chatlog').textContent = '';
  setCenter('');
  if (document.pointerLockElement) document.exitPointerLock();
}

function lock() {
  const el = renderer.domElement;
  try {
    const r = el.requestPointerLock({ unadjustedMovement: true });
    if (r && r.catch) r.catch(() => el.requestPointerLock());
  } catch {
    el.requestPointerLock();
  }
}

$('name').value = store.get('fps.name') || '';
$('room').value = cleanRoom(decodeURIComponent(location.hash.slice(1))) || randomRoom();
$('sens').value = sens;
$('sens-out').textContent = sens.toFixed(1);
updateShare();
if (matchMedia('(pointer: coarse)').matches && !matchMedia('(pointer: fine)').matches) $('mobile-note').hidden = false;
if (noWebGL) {
  setStatus('你的浏览器没有开启 WebGL（3D 显示），玩不了。试试换 Chrome / Edge，或在设置里打开“硬件加速”。', true);
  if (!LOCAL) $('play').disabled = true;
}
if (LOCAL) window.__fps = { me, remotes, info, onMessage, send, tryFire, camera, physics, currentSpread, keys, setLocked(v) { locked = v; }, get ws() { return ws; } };

$('room').addEventListener('input', updateShare);
$('test-step').addEventListener('click', () => {
  sfx.unlock();
  for (let i = 0; i < 4; i++) setTimeout(() => sfx.step(0.42, i % 2 ? 0.25 : -0.25), i * 340);
});
$('random-room').addEventListener('click', () => { $('room').value = randomRoom(); updateShare(); });
$('sens').addEventListener('input', () => {
  sens = Number($('sens').value);
  $('sens-out').textContent = sens.toFixed(1);
  store.set('fps.sens', String(sens));
});
$('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('share-link').href);
    $('copy').textContent = '已复制';
  } catch {
    $('copy').textContent = '复制失败';
  }
  setTimeout(() => { $('copy').textContent = '复制'; }, 1500);
});
$('share-link').addEventListener('click', (e) => e.preventDefault());

function play() {
  const name = $('name').value.trim().slice(0, 16);
  const room = cleanRoom($('room').value);
  if (!room) { setStatus('请填一个房间码。', true); return; }
  $('room').value = room;
  store.set('fps.name', name);
  roomCode = room;
  history.replaceState(null, '', `#${room}`);
  sfx.unlock();
  lock();
  connect(room, name);
}

$('play').addEventListener('click', play);
for (const id of ['name', 'room']) {
  $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') play(); });
}
$('resume').addEventListener('click', lock);
$('leave').addEventListener('click', leaveGame);
renderer.domElement.addEventListener('click', () => { if (inGame && !locked) lock(); });

document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === renderer.domElement;
  if (locked) {
    $('pause').hidden = true;
  } else {
    mouseDown = false;
    keys.clear();
    if (chatOpen) closeChat();
    if (inGame) $('pause').hidden = false;
  }
});

document.addEventListener('mousemove', (e) => {
  if (!locked || !me.alive) return;
  const k = 0.0022 * sens * (camera.fov / HIP_FOV); // 开镜时灵敏度按视角缩小
  me.yaw -= e.movementX * k;
  me.pitch -= e.movementY * k;
  me.pitch = Math.max(-1.55, Math.min(1.55, me.pitch));
  // 玩家自己往下压枪时，抵消待回落的后坐力，避免回落过头
  if (e.movementY > 0) me.recoil = Math.max(0, me.recoil - e.movementY * k);
});
document.addEventListener('mousedown', (e) => {
  if (!locked) return;
  if (e.button === 0) mouseDown = true;
  if (e.button === 2) me.adsHeld = true;
});
document.addEventListener('mouseup', (e) => {
  if (e.button === 0) mouseDown = false;
  if (e.button === 2) me.adsHeld = false;
});
document.addEventListener('contextmenu', (e) => { if (inGame) e.preventDefault(); });

function openChat() {
  chatOpen = true;
  keys.clear();
  mouseDown = false;
  const el = $('chat');
  el.hidden = false;
  el.value = '';
  el.focus();
}

function closeChat() {
  chatOpen = false;
  const el = $('chat');
  el.hidden = true;
  el.blur();
}

$('chat').addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Enter') {
    const text = $('chat').value.trim();
    if (text) send({ t: 'chat', text });
    closeChat();
  } else if (e.key === 'Escape') {
    closeChat();
  }
});

document.addEventListener('keydown', (e) => {
  if (!inGame || chatOpen) return;
  if (e.code === 'Tab') {
    e.preventDefault();
    $('scoreboard').hidden = false;
    renderScores();
  }
  if (!locked) return;
  keys.add(e.code);
  if (e.code === 'Space') e.preventDefault();
  if (e.code === 'KeyR') startReload(performance.now());
  if (e.code === 'KeyT' || e.code === 'Enter') {
    e.preventDefault();
    openChat();
  }
});
document.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  if (e.code === 'Tab' && !intermission) $('scoreboard').hidden = true;
});
window.addEventListener('blur', () => { keys.clear(); mouseDown = false; });

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  gunCamera.aspect = camera.aspect;
  gunCamera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------- 主循环 ----------
let last = performance.now();
let lastSend = 0;
let lastPing = 0;
let bob = 0;

function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - last) / 1000);
  const frameDt = dt;
  last = now;

  if (inGame) {
    // 停火后准星慢慢回落
    if (me.recoil > 0 && now - me.lastFire > 140) {
      const back = Math.min(me.recoil, dt * 0.35);
      me.recoil -= back;
      me.pitch -= back;
    }
    // 物理分步，避免穿墙
    while (dt > 0) {
      const step = Math.min(dt, 1 / 120);
      physics(step);
      dt -= step;
    }

    if (me.reloadUntil && now >= me.reloadUntil) {
      me.reloadUntil = 0;
      me.ammo = MAG;
      updateAmmo();
    }
    if (mouseDown) tryFire(now);
    me.bloom = Math.max(0, me.bloom - 0.05 * (1 / 60));

    if (me.alive && now - lastSend >= SEND_MS) {
      lastSend = now;
      send({ t: 's', p: [r3(me.pos.x), r3(me.pos.y), r3(me.pos.z)], r: [r3(me.yaw), r3(me.pitch)] });
    }
    if (now - lastPing > 2000) {
      lastPing = now;
      send({ t: 'ping', c: now });
    }

    if (!me.alive && !intermission) {
      // 死亡视角：慢慢下沉
      camera.position.y = Math.max(me.pos.y + 0.3, camera.position.y - 0.02);
    } else {
      camera.position.set(me.pos.x, me.pos.y + EYE, me.pos.z);
    }
    camera.rotation.set(me.pitch, me.yaw, 0);

    // 开镜：右键按住；换弹/死亡时自动退镜
    const adsTarget = me.adsHeld && me.alive && locked && !(me.reloadUntil > now) ? 1 : 0;
    me.ads += (adsTarget - me.ads) * Math.min(1, frameDt * 14);
    if (Math.abs(me.ads - adsTarget) < 0.001) me.ads = adsTarget;
    const fov = HIP_FOV + (ADS_FOV - HIP_FOV) * me.ads;
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
      gunCamera.fov = 60 - 15 * me.ads;
      gunCamera.updateProjectionMatrix();
    }
    $('crosshair').style.opacity = String(1 - me.ads);

    const rt = now - INTERP_MS;
    for (const r of remotes.values()) r.update(rt, now, frameDt);

    // 枪模：走路晃动 + 后坐力 + 换弹动画
    const horiz = Math.hypot(me.vel.x, me.vel.z);
    if (me.onGround) bob += horiz * 0.016;
    me.kick = Math.max(0, me.kick - 0.15);
    const reloading = me.reloadUntil > now;
    const rk = reloading ? Math.sin(((me.reloadUntil - now) / RELOAD_MS) * Math.PI) : 0;
    const sway = 0.012 * (horiz / WALK) * (1 - me.ads * 0.8);
    gun.position.lerpVectors(GUN_REST, GUN_ADS, me.ads);
    gun.position.x += Math.sin(bob) * sway;
    gun.position.y += Math.abs(Math.cos(bob)) * sway - rk * 0.15;
    gun.position.z += me.kick * (0.06 - me.ads * 0.035);
    gun.rotation.set(me.kick * 0.08 - rk * 0.6, 0, rk * 0.3);
    gun.visible = me.alive;
    if (flash.visible && now - me.lastFire > 45) flash.visible = false;

    const bar = $('reload-bar');
    bar.classList.toggle('on', reloading);
    if (reloading) bar.firstElementChild.style.width = `${(1 - (me.reloadUntil - now) / RELOAD_MS) * 100}%`;

    const gap = 4 + currentSpread() * 260;
    $('crosshair').style.setProperty('--gap', `${gap.toFixed(1)}px`);
  } else {
    // 菜单背景：镜头绕场缓慢旋转
    const a = now * 0.00005;
    camera.position.set(Math.sin(a) * 34, 16, Math.cos(a) * 34);
    camera.lookAt(0, 0, 0);
    gun.visible = false;
  }

  updateEffects(now);
  renderer.clear();
  renderer.render(scene, camera);
  renderer.clearDepth();
  renderer.render(gunScene, gunCamera);
}
requestAnimationFrame(frame);

function r3(n) { return Math.round(n * 1000) / 1000; }
