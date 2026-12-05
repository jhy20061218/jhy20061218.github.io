import * as THREE from './vendor/three.module.min.js';
import { BOXES, ARENA, rayBox, rayMap } from './map.js?v=20';
import * as sfx from './audio.js?v=20';
import { WEAPON_STATS, PRIMARIES, SECONDARIES, KNIVES } from './weapon-stats.js?v=20';
import { Character } from './character.js?v=20';
import { PostFX } from './post.js?v=20';
import { buildProp, PROP_KINDS } from './props.js?v=20';
import { buildGun, buildKnife, applyInspect, applyKnifeDraw, resetInspect, applyMelee, applyDraw, applyReload, applyAction, setReloadParts, createArms, KNIFE_POSE, poseKnife, INSPECT_MS } from './viewmodels.js?v=20';

// ---------- 配置 ----------
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const SERVER = LOCAL ? `ws://${location.hostname}:8787` : 'wss://fps.jhy20061218.workers.dev';

const EYE = 1.6;
const HALF_W = 0.35;
const HEIGHT = 1.8;
const CROUCH_H = 1.25; // 蹲下后的碰撞高度
const CROUCH_EYE = 1.05;
const CROUCH_SPEED = 0.45; // 蹲着走的速度倍率（不会有脚步声）
const SLOTS = ['primary', 'secondary', 'melee'];
const DRAW_MS = 380; // 切枪后多久能开火
const BUY_WINDOW_MS = 10000; // 复活后多少毫秒内换武器立即生效
const AIM_MAX_ANGLE = Math.PI * 0.55; // 自瞄最多锁定离准心多远的人（约 100°）
const WALK = 6.0;
const QUIET = 3.0; // 按住 Shift 静步：慢、没有脚步声
const STEP_SPEED = 4.0; // 水平速度超过这个才会发出脚步声
const STEP_LEN = 2.1; // 每走多少米响一步
const STEP_RANGE = 38; // 脚步声能传多远（米）
// 移动手感（CS 的地面摩擦 + 加速度模型，参数比 CS:GO 更干脆，接近 Valorant）：
//   CS:GO：friction 5.2 / accelerate 5.5 / stopspeed 80u（≈2 m/s），松手约 0.4 秒停、滑 0.9 米
//   这里：松手约 0.27 秒停、滑 0.7 米；按反方向键急停约 0.08 秒；起步约 0.2 秒到全速
const GROUND_ACCEL = 8.5; // 加速度 = 它 × 目标速度（每秒）
const FRICTION = 6.5;
const STOP_SPEED = 2.8; // 低于这个速度时按固定减速度刹停，避免无限滑行
const AIR_ACCEL = 4; // 空中加速度（A/D + 甩鼠标可以空中转向）
const AIR_WISH_CAP = 1.2;
const AIR_TURN = 2.6; // 空中按住方向键时，速度方向向按键方向转动的角速度（弧度/秒）
const HIP_FOV = 78;
const ADS_SPEED = 0.8; // 开镜时移动速度倍率
const GRAVITY = 22;
const JUMP_V = 7.6;
const SEND_MS = 1000 / 25; // 位置上报频率（只在有变化时发）
const KEEPALIVE_MS = 500;
// 其他玩家的插值延迟：根据快照到达间隔和抖动自动调整（约 45~120ms）
let interpMs = 70;
let snapInterval = 33;
let snapJitter = 5;
let lastSnapAt = 0;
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
    setPixelRatio: noop, setSize: noop, clear: noop, clearDepth: noop, render: noop, setRenderTarget: noop,
  };
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.autoClear = false;
// 电影感色调映射：高光不过曝、颜色更自然
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
$('view').appendChild(renderer.domElement);

const HORIZON = 0xcfe0f0;
const scene = new THREE.Scene();
scene.background = new THREE.Color(HORIZON);
scene.fog = new THREE.Fog(HORIZON, 55, 150);

const camera = new THREE.PerspectiveCamera(78, window.innerWidth / window.innerHeight, 0.1, 400); // 枪模在单独场景里，主相机近平面可以远一点，深度精度更好
camera.rotation.order = 'YXZ';

// 渐变天空球（带云和太阳光晕）
const SUN_DIR = new THREE.Vector3(28, 50, 18).normalize();
function makeSky(radius, withClouds = true) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color(0x2d6cc4) },
      horizon: { value: new THREE.Color(HORIZON) },
      bottom: { value: new THREE.Color(0x8a9199) },
      sunDir: { value: SUN_DIR },
      clouds: { value: withClouds ? 1 : 0 },
      sunK: { value: withClouds ? 1 : 0.12 },
    },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 bottom; uniform vec3 sunDir; uniform float clouds; uniform float sunK; varying vec3 vDir;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
      float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; } return v; }
      void main(){
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 c = h > 0.0 ? mix(horizon, top, pow(h, 0.5)) : mix(horizon, bottom, pow(-h, 0.4));
        float s = max(dot(d, sunDir), 0.0);
        // 地平线附近一圈暖色的大气散射
        c += vec3(1.0, 0.78, 0.55) * pow(1.0 - abs(h), 6.0) * (0.12 + 0.25 * pow(s, 3.0));
        // 云：投到一个高空平面上的分形噪声
        if (clouds > 0.5 && h > 0.0) {
          vec2 uv = d.xz / (h + 0.12) * 1.6;
          float n = fbm(uv + vec2(3.0, 1.0));
          float cov = smoothstep(0.48, 0.78, n) * smoothstep(0.0, 0.18, h);
          float lit = 0.75 + 0.5 * pow(s, 4.0);
          vec3 cc = mix(vec3(0.78, 0.82, 0.9), vec3(1.15, 1.08, 1.0), smoothstep(0.5, 0.85, n)) * lit;
          c = mix(c, cc, cov * 0.85);
        }
        // 太阳本体 + 光晕（HDR 值，后期泛光会把它晕开）
        c += vec3(1.0, 0.9, 0.72) * (pow(s, 900.0) * 40.0 * sunK + pow(s, 64.0) * 0.6 + pow(s, 8.0) * 0.15);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 24), mat);
}
const sky = makeSky(350);
sky.renderOrder = -1;
scene.add(sky);

const hemi = new THREE.HemisphereLight(0xcfe0ff, 0x7a6a58, 0.62);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffe8c8, 2.9);
sun.position.set(28, 50, 18);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 140 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
scene.add(sun);
// 开枪时的枪口闪光照亮周围（平时强度 0，保持常驻避免着色器重编译）
const muzzleLight = new THREE.PointLight(0xffc27a, 0, 7, 2);
scene.add(muzzleLight);

// 环境反射：把天空烘成环境贴图，金属（枪、刀）就有真实的反光
let envTex = null;
if (!noWebGL) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(makeSky(10, false));
  envTex = pmrem.fromScene(envScene, 0.02).texture;
  scene.environment = envTex;
  pmrem.dispose();
}

// 真实天空的 HDR 全景（Poly Haven，CC0）做环境光和反射：金属、湿润表面上能看到真实的天空和云。
// 背景还是用上面的程序天空（更清晰），HDR 只用来照明。.hdr 是 RGBE 格式，这里自己解析
function parseRGBE(buf) {
  const b = new Uint8Array(buf);
  let p = 0;
  const line = () => { let s = ''; while (p < b.length && b[p] !== 10) s += String.fromCharCode(b[p++]); p++; return s; };
  if (!line().startsWith('#?')) throw new Error('not RGBE');
  for (let l = line(); l !== ''; l = line()) { if (p >= b.length) throw new Error('bad header'); }
  const m = /-Y (\d+) \+X (\d+)/.exec(line());
  if (!m) throw new Error('bad size');
  const h = +m[1], w = +m[2];
  const out = new Float32Array(w * h * 4);
  const row = new Uint8Array(w * 4);
  for (let y = 0; y < h; y++) {
    if (b[p] === 2 && b[p + 1] === 2 && ((b[p + 2] << 8) | b[p + 3]) === w) {
      p += 4; // 新式按通道的行程编码
      for (let c = 0; c < 4; c++) {
        for (let x = 0; x < w;) {
          let n = b[p++];
          if (n > 128) { n -= 128; const v = b[p++]; while (n--) row[(x++) * 4 + c] = v; }
          else while (n--) row[(x++) * 4 + c] = b[p++];
        }
      }
    } else { row.set(b.subarray(p, p + w * 4)); p += w * 4; }
    for (let x = 0; x < w; x++) {
      const e = row[x * 4 + 3];
      const f = e ? 2 ** (e - 136) : 0;
      const o = ((h - 1 - y) * w + x) * 4; // 第一行是最上面；纹理第一行是最下面
      out[o] = row[x * 4] * f; out[o + 1] = row[x * 4 + 1] * f; out[o + 2] = row[x * 4 + 2] * f; out[o + 3] = 1;
    }
  }
  return { w, h, data: out };
}
function loadHDREnv(url, onEnv) {
  fetch(url).then((r) => r.arrayBuffer()).then((buf) => {
    const { w, h, data } = parseRGBE(buf);
    // 把全景转一下，让 HDR 里的太阳和场景里的太阳在同一个方位
    let best = 0, bx = 0, sum = 0, wsum = 0;
    for (let y = 0; y < h; y++) {
      const cw = Math.cos(((y + 0.5) / h - 0.5) * Math.PI);
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        const L = data[o] * 0.2126 + data[o + 1] * 0.7152 + data[o + 2] * 0.0722;
        if (L > best) { best = L; bx = x; }
        sum += Math.min(L, 4) * cw; wsum += cw;
      }
    }
    const want = Math.atan2(SUN_DIR.z, SUN_DIR.x) / (Math.PI * 2) + 0.5;
    const shift = Math.round((want - (bx + 0.5) / w) * w);
    // 亮度归一到和程序天空差不多，太阳本体压低（直射光已经由平行光负责，避免重复）
    const k = 0.35 / (sum / wsum);
    const half = new Uint16Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const src = (y * w + x) * 4;
        const dst = (y * w + (((x + shift) % w) + w) % w) * 4;
        for (let c = 0; c < 3; c++) half[dst + c] = THREE.DataUtils.toHalfFloat(Math.min(data[src + c] * k, 6));
        half[dst + 3] = THREE.DataUtils.toHalfFloat(1);
      }
    }
    const tex = new THREE.DataTexture(half, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.colorSpace = THREE.LinearSRGBColorSpace;
    tex.magFilter = tex.minFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    const pm = new THREE.PMREMGenerator(renderer);
    const env = pm.fromEquirectangular(tex).texture;
    pm.dispose();
    tex.dispose();
    onEnv(env);
  }).catch((e) => console.warn('HDR 环境贴图加载失败', e));
}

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

function speckle(g, s, n, alpha, size = 3) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${Math.random() * alpha})`;
    const r = Math.random() * size + 0.5;
    g.fillRect(Math.random() * s, Math.random() * s, r, r);
  }
}

// 由颜色贴图的明暗生成法线贴图：凹缝、颗粒、木纹都有立体感，配合低角度阳光很明显
function normalFrom(tex, strength = 2, invert = false) {
  const src = tex.image;
  const s = src.width;
  const data = src.getContext('2d').getImageData(0, 0, s, s).data;
  const hgt = new Float32Array(s * s);
  for (let i = 0; i < s * s; i++) {
    const l = (data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11) / 255;
    hgt[i] = invert ? 1 - l : l;
  }
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  const out = g.createImageData(s, s);
  const at = (x, y) => hgt[((y + s) % s) * s + ((x + s) % s)];
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const o = (y * s + x) * 4;
      out.data[o] = (-dx / len * 0.5 + 0.5) * 255;
      out.data[o + 1] = (dy / len * 0.5 + 0.5) * 255;
      out.data[o + 2] = (1 / len * 0.5 + 0.5) * 255;
      out.data[o + 3] = 255;
    }
  }
  g.putImageData(out, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.copy(tex.repeat);
  t.anisotropy = tex.anisotropy;
  return t;
}

// 地面：2×2 米的水泥地砖，每块颜色略有差别
const floorTex = canvasTex(512, (g, s) => {
  const half = s / 2;
  for (let ty = 0; ty < 2; ty++) {
    for (let tx = 0; tx < 2; tx++) {
      const v = 104 + Math.floor(Math.random() * 16);
      g.fillStyle = `rgb(${v},${v + 4},${v + 12})`;
      g.fillRect(tx * half, ty * half, half, half);
    }
  }
  speckle(g, s, 6000, 0.07, 2.5);
  for (let i = 0; i < 40; i++) { // 污渍
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    const x = Math.random() * s;
    const y = Math.random() * s;
    const r = 10 + Math.random() * 40;
    g.save();
    g.translate(x, y);
    g.scale(r, r);
    gr.addColorStop(0, 'rgba(0,0,0,0.08)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  }
  g.strokeStyle = 'rgba(30,32,38,0.55)';
  g.lineWidth = 3;
  for (const k of [0, half, s]) {
    g.beginPath(); g.moveTo(k, 0); g.lineTo(k, s); g.stroke();
    g.beginPath(); g.moveTo(0, k); g.lineTo(s, k); g.stroke();
  }
}, ARENA / 2);

// 墙面：中性灰的细颗粒 + 浇筑分缝，颜色由材质决定
const concreteTex = canvasTex(256, (g, s) => {
  g.fillStyle = '#d8d8d8';
  g.fillRect(0, 0, s, s);
  speckle(g, s, 3500, 0.09, 2);
  g.fillStyle = 'rgba(0,0,0,0.12)';
  g.fillRect(0, s - 2, s, 2);
  g.fillRect(s - 2, 0, 2, s);
  for (const [x, y] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
    g.fillStyle = 'rgba(0,0,0,0.18)';
    g.beginPath(); g.arc(x * s, y * s, 2.5, 0, Math.PI * 2); g.fill();
  }
});

const crateTex = canvasTex(256, (g, s) => {
  g.fillStyle = '#b37a3e';
  g.fillRect(0, 0, s, s);
  for (let y = 0; y < s; y += 32) {
    g.fillStyle = `rgba(0,0,0,${0.04 + Math.random() * 0.08})`;
    g.fillRect(0, y, s, 30);
    g.fillStyle = 'rgba(60,30,10,0.35)';
    g.fillRect(0, y + 30, s, 2);
    for (let k = 0; k < 14; k++) { // 木纹
      g.strokeStyle = `rgba(80,45,15,${Math.random() * 0.25})`;
      g.beginPath();
      const yy = y + Math.random() * 30;
      g.moveTo(0, yy);
      g.bezierCurveTo(s * 0.3, yy + Math.random() * 6 - 3, s * 0.6, yy + Math.random() * 6 - 3, s, yy);
      g.stroke();
    }
  }
  g.strokeStyle = '#6e4520';
  g.lineWidth = 22;
  g.strokeRect(11, 11, s - 22, s - 22);
  g.beginPath();
  g.moveTo(18, 18);
  g.lineTo(s - 18, s - 18);
  g.stroke();
  g.fillStyle = '#4b4f55';
  for (const [x, y] of [[14, 14], [s - 14, 14], [14, s - 14], [s - 14, s - 14]]) {
    g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill();
  }
});

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(ARENA * 2, ARENA * 2),
  new THREE.MeshStandardMaterial({
    map: floorTex, normalMap: noWebGL ? null : normalFrom(floorTex, 3), normalScale: new THREE.Vector2(1, 1),
    roughness: 0.86, envMapIntensity: 0.55,
  }),
);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const concreteNormal = noWebGL ? null : normalFrom(concreteTex, 4);
const crateNormal = noWebGL ? null : normalFrom(crateTex, 2.5);
const wallMat = (color, roughness = 0.85) => new THREE.MeshStandardMaterial({
  color, map: concreteTex, normalMap: concreteNormal, roughness, vertexColors: true, envMapIntensity: 0.55,
});
const MATS = {
  // 写实配色：浇筑混凝土外墙、浅色平台、灰绿色混凝土掩体、旧红砖色柱子
  wall: wallMat(0x8f8a80, 0.9),
  platform: wallMat(0xc9c1b2, 0.85),
  cover: wallMat(0x6e7a6c, 0.82),
  pillar: wallMat(0xa2593a, 0.8),
  crate: new THREE.MeshStandardMaterial({ map: crateTex, normalMap: crateNormal, roughness: 0.8, vertexColors: true, envMapIntensity: 0.4 }),
};
// 真实扫描的 PBR 贴图（Poly Haven，CC0）：颜色、法线、粗糙度三张一组。
// 贴图加载完之前先用上面程序生成的贴图，加载完再换上，不会出现一瞬间的黑面。
// 方块的 UV 是“世界坐标 / 2 米”，所以 repeat = 2 / 贴图对应的实际尺寸（米）
const texLoader = new THREE.TextureLoader();
function applyPBR(mat, id, meters, { color = 0xffffff, roughness = 1, normal = 1, repeat = 2 / meters } = {}) {
  if (noWebGL) return;
  const set = {};
  let n = 0;
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  for (const [key, suffix] of [['map', 'diff'], ['normalMap', 'nor_gl'], ['roughnessMap', 'rough']]) {
    set[key] = texLoader.load(`assets/tex/${id}_${suffix}_1k.jpg`, () => {
      if (++n < 3) return;
      Object.assign(mat, set);
      mat.color.set(color);
      mat.roughness = roughness;
      mat.normalScale.set(normal, normal);
      mat.needsUpdate = true;
    });
    const t = set[key];
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat, repeat);
    t.anisotropy = aniso;
    if (key === 'map') t.colorSpace = THREE.SRGBColorSpace;
  }
}
applyPBR(floor.material, 'concrete_floor_worn_001', 2, { repeat: ARENA, color: 0xd8d8d8 });
applyPBR(MATS.wall, 'concrete_wall_008', 2.5, { color: 0xf2efe8 });
applyPBR(MATS.platform, 'concrete_floor_02', 2, { color: 0xe6e2da });
// 防撞墩：浇筑混凝土
const barrierMat = new THREE.MeshStandardMaterial({ color: 0xb8b3aa, roughness: 0.9, envMapIntensity: 0.5 });
applyPBR(barrierMat, 'concrete_wall_008', 2.5, { color: 0xe4e0d8 });
applyPBR(MATS.pillar, 'red_brick_03', 1, { normal: 1.2 });
applyPBR(MATS.crate, 'weathered_brown_planks', 1, { repeat: 1 });

const edgeMat = new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.18 });
const FOG = scene.fog;

// 方块的 UV 按世界坐标铺（墙面纹理不会被拉伸），顶点颜色做贴地处的“环境光遮蔽”暗角
function worldBox(bx) {
  const w = bx.max[0] - bx.min[0];
  const h = bx.max[1] - bx.min[1];
  const d = bx.max[2] - bx.min[2];
  const geo = new THREE.BoxGeometry(w, h, d);
  geo.translate((bx.min[0] + bx.max[0]) / 2, (bx.min[1] + bx.max[1]) / 2, (bx.min[2] + bx.max[2]) / 2);
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const uv = geo.attributes.uv;
  const col = new Float32Array(pos.count * 3);
  const tile = 2;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = Math.abs(nor.getX(i));
    const ny = Math.abs(nor.getY(i));
    if (bx.kind !== 'crate') {
      if (ny > 0.5) uv.setXY(i, x / tile, z / tile);
      else if (nx > 0.5) uv.setXY(i, z / tile, y / tile);
      else uv.setXY(i, x / tile, y / tile);
    }
    let c = 1;
    if (ny < 0.5) c = 0.62 + 0.38 * Math.min(1, y / 1.3); // 越靠近地面越暗
    else if (nor.getY(i) < 0) c = 0.5;
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = c;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

for (const bx of BOXES) {
  if (PROP_KINDS.has(bx.kind)) {
    if (!noWebGL) scene.add(buildProp(bx, { concrete: barrierMat }));
    continue;
  }
  const geo = worldBox(bx);
  const mesh = new THREE.Mesh(geo, MATS[bx.kind]);
  mesh.castShadow = bx.kind !== 'wall';
  mesh.receiveShadow = true;
  scene.add(mesh);
  scene.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat));
}

// 地面上的“接触阴影”：每个方块底部一圈柔和的暗边
const contactTex = canvasTex(64, (g, s) => {
  const gr = g.createLinearGradient(0, 0, 0, s);
  gr.addColorStop(0, 'rgba(0,0,0,0.38)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, s, s);
});
contactTex.wrapS = contactTex.wrapT = THREE.ClampToEdgeWrapping;
const contactMat = new THREE.MeshBasicMaterial({ map: contactTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
for (const bx of BOXES) {
  if (bx.min[1] > 0.01 || bx.kind === 'wall' || bx.kind === 'barrel') continue;
  const cx = (bx.min[0] + bx.max[0]) / 2;
  const cz = (bx.min[2] + bx.max[2]) / 2;
  const w = bx.max[0] - bx.min[0];
  const d = bx.max[2] - bx.min[2];
  const band = 0.55;
  for (const [x, z, len, rot] of [
    [cx, bx.max[2] + band / 2, w, 0], [cx, bx.min[2] - band / 2, w, Math.PI],
    [bx.max[0] + band / 2, cz, d, Math.PI / 2], [bx.min[0] - band / 2, cz, d, -Math.PI / 2],
  ]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(len, band), contactMat);
    m.rotation.set(-Math.PI / 2, 0, rot);
    m.position.set(x, 0.005, z);
    scene.add(m);
  }
}

// 画质：低 / 中 / 高
const QUALITY = {
  low: { ratio: 0.8, shadow: 0, post: false },
  mid: { ratio: 1.25, shadow: 2048, post: true, aoSamples: 8 },
  high: { ratio: 2, shadow: 4096, post: true, aoSamples: 14 },
};
// 中/高画质走后期管线：SSAO、泛光、大气雾、调色；低画质保持原来的直接渲染
const post = new PostFX(renderer);
post.sunDir.copy(SUN_DIR);
post.fogColor.set(HORIZON);
function applyQuality(q) {
  const cfg = QUALITY[q] || QUALITY.high;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, cfg.ratio));
  renderer.setSize(window.innerWidth, window.innerHeight);
  const usePost = cfg.post && !noWebGL;
  post.configure({ enabled: usePost, ao: true, aoSamples: cfg.aoSamples });
  scene.fog = usePost ? null : FOG; // 后期里有更真实的高度雾
  edgeMat.visible = !usePost; // 有 AO 时不需要描边
  renderer.toneMappingExposure = usePost ? 1.0 : 1.05;
  const wantShadow = cfg.shadow > 0;
  if (renderer.shadowMap.enabled !== wantShadow) {
    renderer.shadowMap.enabled = wantShadow;
    scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
  }
  if (wantShadow && sun.shadow.mapSize.x !== cfg.shadow) {
    sun.shadow.mapSize.set(cfg.shadow, cfg.shadow);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  }
}

// ---------- 第一人称枪模（单独一个场景渲染，避免穿墙） ----------
const gunScene = new THREE.Scene();
const gunCamera = new THREE.PerspectiveCamera(60, camera.aspect, 0.01, 10);
gunScene.environment = envTex;
if (!noWebGL) {
  loadHDREnv('assets/hdri/sky_1k.hdr', (env) => {
    if (envTex) envTex.dispose();
    envTex = env;
    scene.environment = env;
    gunScene.environment = env;
  });
}
gunScene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 0.9));
const gunSun = new THREE.DirectionalLight(0xfff0d8, 1.6);
gunSun.position.set(1, 2, 1);
gunScene.add(gunSun);

// 所有武器的模型都先建好，切枪时只切换显示
const viewmodels = {};
for (const id of [...PRIMARIES, ...SECONDARIES]) {
  const vm = buildGun(id);
  vm.group.visible = false;
  gunScene.add(vm.group);
  viewmodels[id] = vm;
}
const knifeModels = {};
for (const type of Object.keys(KNIVES)) {
  const vm = buildKnife(type);
  vm.group.visible = false;
  gunScene.add(vm.group);
  knifeModels[type] = vm;
}
const updateArms = createArms(gunScene);

// 背包：选中的配置（loadout）和本条命实际在用的（me.equip）
function loadLoadout() {
  let l = {};
  try { l = JSON.parse(store.get('fps.loadout') || '{}') || {}; } catch { l = {}; }
  return {
    primary: PRIMARIES.includes(l.primary) ? l.primary : 'rifle',
    secondary: SECONDARIES.includes(l.secondary) ? l.secondary : 'pistol',
    knife: KNIVES[l.knife] ? l.knife : 'forward',
  };
}
const loadout = loadLoadout();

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
    this.char = new Character(p.color);
    this.group = this.char.root;
    this.tag = nameTag(p.name, p.color);
    this.group.add(this.tag);
    this.crouch = p.c & 1 ? 1 : 0;
    this.crouchK = this.crouch;
    this.reloadAt = 0;
    this.char.setWeapon(p.w || 'rifle', 0, true);
    scene.add(this.group);

    this.buf = [];
    this.pos = new THREE.Vector3(...p.p);
    this.yaw = p.r ? p.r[0] : 0;
    this.pitch = 0;
    this.flashUntil = 0;
    this.lastPos = this.pos.clone();
    this.vel = new THREE.Vector3();
    this.stepDist = 0;
    this.setAlive(p.alive);
    this.group.position.copy(this.pos);
  }

  setWeapon(w) {
    if (w !== this.char.weapon) this.reloadAt = 0;
    this.char.setWeapon(w, performance.now());
  }

  // 当前高度（蹲下变矮），命中盒和瞄准点都用它
  get height() { return 1.86 - 0.56 * this.crouchK; }

  push(t, x, y, z, yaw, pitch, c, w) {
    this.buf.push({ t, x, y, z, yaw, pitch });
    this.crouch = c & 1 ? 1 : 0;
    // c 的第 2 位：正在换弹
    const reloading = !!(c & 2);
    if (reloading && !this.reloadAt) this.reloadAt = t;
    else if (!reloading) this.reloadAt = 0;
    if (w) this.setWeapon(w);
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
    if (alive) {
      this.char.revive();
      this.group.visible = true;
      this.tag.visible = true;
      this.deadUntil = 0;
    } else if (this.group.visible) {
      // 倒地动画播完再消失
      const now = performance.now();
      this.char.die(now);
      this.tag.visible = false;
      this.deadUntil = now + 2600;
    }
    this.reloadAt = 0;
  }

  update(rt, now, dt) {
    const b = this.buf;
    if (b.length) {
      while (b.length > 2 && b[1].t <= rt) b.shift();
      const a = b[0];
      const c = b[1];
      if (c && rt > c.t) {
        // 快照来晚了：按最后的速度往前外推一小段（最多 100ms），避免人物卡顿
        const dtv = Math.max(1, c.t - a.t);
        const ex = Math.min(rt - c.t, 100) / dtv;
        this.pos.set(c.x + (c.x - a.x) * ex, c.y, c.z + (c.z - a.z) * ex);
        this.yaw = c.yaw;
        this.pitch = c.pitch;
      } else if (c && rt >= a.t) {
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
    // 速度（平滑一下，给走路动画用）
    if (dt > 0) {
      const k = Math.min(1, dt * 12);
      const d = this.lastPos.distanceTo(this.pos);
      if (d < 2) {
        this.vel.x += ((this.pos.x - this.lastPos.x) / dt - this.vel.x) * k;
        this.vel.y += ((this.pos.y - this.lastPos.y) / dt - this.vel.y) * k;
        this.vel.z += ((this.pos.z - this.lastPos.z) / dt - this.vel.z) * k;
      }
    }
    this.footsteps(dt);
    this.crouchK += (this.crouch - this.crouchK) * Math.min(1, dt * 12);
    this.tag.position.y = this.height + 0.39;
    this.group.position.copy(this.pos);
    this.group.rotation.y = this.yaw;
    if (!this.alive) {
      if (this.deadUntil && now > this.deadUntil) this.group.visible = false;
      if (!this.group.visible) return;
    }
    // 世界速度 → 人物局部（-Z 朝前）
    const c = Math.cos(this.yaw);
    const sn = Math.sin(this.yaw);
    const st = WEAPON_STATS[this.char.weapon];
    const reloadT = this.reloadAt && st && st.reload ? Math.min(1, (now - this.reloadAt) / st.reload) : null;
    this.char.setFlash(now < this.flashUntil);
    this.char.update({
      lvx: this.vel.x * c - this.vel.z * sn,
      lvz: this.vel.x * sn + this.vel.z * c,
      air: Math.abs(this.vel.y) > 0.9,
      crouch: this.crouchK,
      pitch: this.pitch,
      reloadT: reloadT !== null && reloadT < 1 ? reloadT : null,
    }, dt, now);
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
    const h = this.height;
    const th = rayBox(o, d, [p.x - 0.25, p.y + h - 0.46, p.z - 0.25], [p.x + 0.25, p.y + h, p.z + 0.25], maxDist);
    const tb = rayBox(o, d, [p.x - 0.35, p.y, p.z - 0.35], [p.x + 0.35, p.y + h - 0.46, p.z + 0.35], maxDist);
    if (th === null && tb === null) return null;
    if (tb === null || (th !== null && th <= tb)) return { t: th, head: true };
    return { t: tb, head: false };
  }

  dispose() {
    scene.remove(this.group);
    this.char.dispose();
    this.tag.material.map.dispose();
    this.tag.material.dispose();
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
  ammo: {}, // 每把枪各自的子弹
  equip: { ...loadout },
  slot: 'primary',
  drawUntil: 0,
  nextFire: 0,
  clickAt: 0, // 半自动武器：最近一次按下左键的时间
  reloadUntil: 0,
  reloadWeapon: '',
  lastFire: 0,
  inspectStart: 0,
  meleeStart: 0,
  meleeHeavy: false,
  adsBlockUntil: 0, // 狙击枪开枪后拉栓期间自动退镜
  spawnAt: 0,
  crouch: false,
  eye: EYE,
  height: HEIGHT,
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
  const y1 = me.pos.y + me.height;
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
      if (delta > 0) me.pos.y = b.min[1] - me.height - 1e-4;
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

  // 蹲：Ctrl 或 C 按住。头顶有东西时站不起来
  const wantCrouch = canMove && (keys.has('ControlLeft') || keys.has('ControlRight') || keys.has('KeyC'));
  if (wantCrouch && !me.crouch) {
    me.crouch = true;
    me.height = CROUCH_H;
  } else if (!wantCrouch && me.crouch) {
    me.height = HEIGHT;
    if (collides().length) me.height = CROUCH_H;
    else me.crouch = false;
  }

  let speed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? QUIET : WALK;
  if (me.crouch && me.onGround) speed = WALK * CROUCH_SPEED;
  if (me.ads > 0.5 && me.slot !== 'melee') speed *= ADS_SPEED;
  speed *= curStats().speed || 1;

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
  const st = curStats();
  if (st.slot === 'melee') return 0;
  const horiz = Math.hypot(me.vel.x, me.vel.z);
  const moveK = Math.max(0, Math.min(1, (horiz - 1.0) / (WALK - 1.0)));
  const adsK = 1 + ((st.adsSpread ?? 1) - 1) * me.ads;
  let s = (st.base + me.bloom) * adsK + moveK * st.move + (me.onGround ? 0 : 0.12);
  if (me.crouch && me.onGround) s *= 0.75;
  return s;
}

// ---------- 武器 ----------
function curWeaponId() {
  if (me.slot === 'melee') return 'knife';
  return me.equip[me.slot];
}
function curStats() { return WEAPON_STATS[curWeaponId()]; }
function curVM() {
  return me.slot === 'melee' ? knifeModels[loadout.knife] : viewmodels[curWeaponId()];
}

function switchSlot(slot, now = performance.now()) {
  if (slot === me.slot || !me.alive) return;
  me.prevVM = curVM();
  me.slot = slot;
  me.twirlStart = slot === 'melee' ? now + DRAW_MS * 0.35 : 0; // 掏刀转刀
  me.drawUntil = now + DRAW_MS;
  me.nextFire = 0; // 切枪动作本身（DRAW_MS）就是冷却
  me.reloadUntil = 0;
  me.inspectStart = 0;
  me.meleeStart = 0;
  me.bloom = 0;
  for (const vm of [...Object.values(viewmodels), ...Object.values(knifeModels)]) resetInspect(vm);
  sfx.click();
  updateAmmo();
}

function cycleSlot(dir) {
  const i = SLOTS.indexOf(me.slot);
  switchSlot(SLOTS[(i + dir + SLOTS.length) % SLOTS.length]);
}

function refillAmmo() {
  for (const id of [...PRIMARIES, ...SECONDARIES]) me.ammo[id] = WEAPON_STATS[id].mag;
}

function startInspect(now) {
  if (!me.alive || me.reloadUntil > now || me.ads > 0.2 || now < me.drawUntil) return;
  me.inspectStart = now;
  me.twirlStart = 0;
  sfx.click(0.2);
}

function inspectDuration() {
  const vm = curVM();
  return INSPECT_MS[vm.kind === 'gun' ? 'gun' : vm.type];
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

function canAct(now) {
  return me.alive && locked && !chatOpen && !intermission && now >= me.drawUntil;
}

function tryFire(now) {
  if (!canAct(now)) return false;
  const id = curWeaponId();
  const st = WEAPON_STATS[id];
  if (now < me.reloadUntil || now < me.nextFire) return false;
  if (me.ammo[id] <= 0) {
    me.nextFire = now + 250;
    sfx.empty();
    startReload(now);
    return false;
  }
  me.nextFire = now + st.fireMs;
  me.lastFire = now;
  me.ammo[id]--;
  me.inspectStart = 0;

  const spread = currentSpread();
  me.bloom = Math.min(0.035, me.bloom + st.recoil * 0.4);
  const o = camera.position.clone();
  const oa = [o.x, o.y, o.z];
  const muzzle = camera.localToWorld(tmpV.set(0.2 * (1 - me.ads), -0.17 + 0.11 * me.ads, -0.9)).clone();

  const hits = [];
  let firstEnd = null;
  let anyHead = false;
  for (let i = 0; i < (st.pellets || 1); i++) {
    // 在散布圆内随机取一点（偏向中心），每一发都不一样
    const ang = Math.random() * Math.PI * 2;
    const rad = spread * (st.pellets ? Math.sqrt(Math.random()) : Math.random());
    const dir = new THREE.Vector3(Math.cos(ang) * rad, Math.sin(ang) * rad, -1)
      .normalize().applyQuaternion(camera.quaternion);
    const da = [dir.x, dir.y, dir.z];
    let best = rayMap(oa, da, st.range);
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
    if (!firstEnd) firstEnd = end;
    if (i < 6) tracer(muzzle, end);
    if (hitId) {
      hits.push([hitId, head]);
      anyHead = anyHead || head;
      spark(end, 0xff3b3b);
      remotes.get(hitId).flashUntil = now + 90;
    } else if (best < st.range) {
      spark(end);
    }
  }
  send({ t: 'f', w: id, o: oa.map(r3), e: [firstEnd.x, firstEnd.y, firstEnd.z].map(r3), hits });

  if (hits.length) {
    showHitmarker(anyHead);
    sfx.hit(anyHead);
  }
  const vm = curVM();
  vm.flash.visible = true;
  muzzleLight.position.copy(muzzle);
  muzzleLight.intensity = st.scope || id === 'shotgun' ? 6 : 3.5;
  vm.flash.rotation.z = Math.random() * Math.PI;
  me.kick = 1;
  const kickUp = st.recoil * (0.8 + Math.random() * 0.4);
  me.pitch = Math.min(1.55, me.pitch + kickUp);
  me.recoil += kickUp;
  me.yaw += (Math.random() - 0.5) * st.recoil * 0.8;
  if (st.scope) me.adsBlockUntil = now + st.fireMs * 0.85; // 狙击：开枪后拉栓退镜
  sfx.shot(0.8, 0, id);
  updateAmmo();
  if (me.ammo[id] === 0) startReload(now + 150);
  return true;
}

// 刀：左键轻击（可按住连砍），右键重击。命中判定是从眼睛往前打几条短射线
function meleeAttack(heavy, now) {
  if (!canAct(now) || now < me.nextFire) return;
  const w = heavy ? 'knife2' : 'knife';
  const st = WEAPON_STATS[w];
  me.nextFire = now + st.fireMs;
  // 连续轻击时正手、反手交替
  me.twirlStart = 0;
  me.meleeAlt = !heavy && me.meleeStart && !me.meleeHeavy && now - me.meleeStart < 900 ? !me.meleeAlt : false;
  me.meleeStart = now;
  me.meleeHeavy = heavy;
  me.inspectStart = 0;

  const o = camera.position;
  const oa = [o.x, o.y, o.z];
  let bestT = st.range;
  let hitId = null;
  for (const [ox, oy] of [[0, 0], [-0.12, 0], [0.12, 0], [0, -0.1], [0, 0.1], [-0.22, 0], [0.22, 0]]) {
    const dir = new THREE.Vector3(ox, oy, -1).normalize().applyQuaternion(camera.quaternion);
    const da = [dir.x, dir.y, dir.z];
    const wall = rayMap(oa, da, st.range);
    for (const r of remotes.values()) {
      if (!r.alive) continue;
      const h = r.ray(oa, da, Math.min(wall, bestT));
      if (h && h.t < bestT) {
        bestT = h.t;
        hitId = r.id;
      }
    }
  }
  send({ t: 'f', w, hits: hitId ? [[hitId, false]] : [] });
  sfx.swing(0.5, 0, heavy);
  if (hitId) {
    remotes.get(hitId).flashUntil = now + 120;
    showHitmarker(false);
    sfx.stab();
  }
}

function startReload(now) {
  const id = curWeaponId();
  const st = WEAPON_STATS[id];
  if (st.slot === 'melee' || me.ammo[id] === st.mag || now < me.reloadUntil || !me.alive) return;
  me.reloadUntil = now + st.reload;
  me.reloadWeapon = id;
  me.inspectStart = 0;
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
  const id = curWeaponId();
  const st = WEAPON_STATS[id];
  const melee = st.slot === 'melee';
  $('weapon-name').textContent = melee ? KNIVES[loadout.knife] : st.name;
  $('ammo').textContent = melee ? '—' : me.ammo[id];
  $('mag').textContent = melee ? '' : `/ ${st.mag}`;
  $('ammo').classList.toggle('empty', !melee && me.ammo[id] === 0);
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
      if (lastSnapAt) {
        const gap = now - lastSnapAt;
        if (gap < 500) {
          snapJitter += (Math.abs(gap - snapInterval) - snapJitter) * 0.1;
          snapInterval += (gap - snapInterval) * 0.1;
          interpMs = Math.max(45, Math.min(120, snapInterval * 1.5 + snapJitter * 2));
        }
      }
      lastSnapAt = now;
      for (const [id, x, y, z, yaw, pitch, c, w] of m.ps) {
        const r = remotes.get(id);
        if (r) r.push(now, x, y, z, yaw, pitch, c, w);
      }
      break;
    case 'shot': {
      const r = remotes.get(m.id);
      if (r) {
        if (m.w === 'knife' || m.w === 'knife2') r.char.swing(now, m.w === 'knife2');
        else r.char.fire(now);
      }
      if (m.w === 'knife' || m.w === 'knife2') {
        if (r) {
          const s = spatial(r.pos, 14);
          sfx.swing(s.vol * 0.5, s.pan, m.w === 'knife2');
        }
        break;
      }
      if (!m.o || !m.e) break;
      const from = r ? r.pos.clone().add(new THREE.Vector3(0, r.height - 0.56, 0)) : new THREE.Vector3(...m.o);
      const to = new THREE.Vector3(...m.e);
      tracer(from, to);
      const s = spatial(from, m.w === 'sniper' ? 110 : 70);
      sfx.shot(Math.max(0.06, s.vol) * 0.7, s.pan, m.w);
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
      const wName = m.w === 'knife' || m.w === 'knife2' ? '刀' : WEAPON_STATS[m.w] ? WEAPON_STATS[m.w].name : '';
      feed(m.k, ` [${wName}]${m.hs ? ' 爆头 ' : ' '}`, m.v);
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
  me.equip = { ...loadout };
  refillAmmo();
  me.slot = 'primary';
  me.prevVM = null;
  me.drawUntil = performance.now() + DRAW_MS;
  me.nextFire = 0;
  me.reloadUntil = 0;
  me.inspectStart = 0;
  me.meleeStart = 0;
  me.crouch = false;
  me.height = HEIGHT;
  me.eye = EYE;
  me.spawnAt = performance.now();
  me.alive = true;
  for (const vm of Object.values(knifeModels)) resetInspect(vm);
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

function enterFullscreen() {
  if (document.fullscreenElement || !document.documentElement.requestFullscreen) return;
  document.documentElement.requestFullscreen({ navigationUI: 'hide' })
    .then(() => navigator.keyboard && navigator.keyboard.lock && navigator.keyboard.lock(GAME_KEYS))
    .catch(() => {});
}

function lock() {
  if (!LOCAL || !noWebGL) enterFullscreen();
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
if (LOCAL) window.__fps = { post, viewmodels, knifeModels, KNIFE_POSE, poseKnife, me, remotes, info, onMessage, send, tryFire, meleeAttack, switchSlot, startInspect, autoAim, curWeaponId, loadout, choose, camera, physics, currentSpread, keys, setLocked(v) { locked = v; }, get ws() { return ws; } };

let quality = store.get('fps.quality') || 'high';
if (!QUALITY[quality]) quality = 'high';
$('quality').value = quality;
applyQuality(quality);
$('quality').addEventListener('change', () => {
  quality = $('quality').value;
  store.set('fps.quality', quality);
  applyQuality(quality);
});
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

// ---------- 背包（B） ----------
function rpm(st) { return Math.round(60000 / st.fireMs); }

function weaponCard(id, kind) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'card';
  b.dataset.id = id;
  b.dataset.kind = kind;
  const name = document.createElement('b');
  const meta = document.createElement('small');
  if (kind === 'knife') {
    name.textContent = KNIVES[id];
    meta.textContent = '左键 50 · 右键重击 75';
  } else {
    const st = WEAPON_STATS[id];
    name.textContent = st.name;
    const dmg = st.pellets ? `${st.pellets}×${st.body}` : `${st.body}`;
    meta.textContent = `身体 ${dmg} · 爆头 ${st.pellets ? st.pellets + '×' + st.head : st.head} · ${rpm(st)} 发/分 · 弹匣 ${st.mag}`;
  }
  b.append(name, meta);
  b.addEventListener('click', () => choose(kind, id));
  return b;
}

function buildBuyMenu() {
  for (const id of PRIMARIES) $('buy-primary').appendChild(weaponCard(id, 'primary'));
  for (const id of SECONDARIES) $('buy-secondary').appendChild(weaponCard(id, 'secondary'));
  for (const id of Object.keys(KNIVES)) $('buy-knife').appendChild(weaponCard(id, 'knife'));
  markChosen();
}

function markChosen() {
  for (const el of document.querySelectorAll('#buy .card')) {
    el.classList.toggle('on', loadout[el.dataset.kind] === el.dataset.id);
  }
}

function choose(kind, id) {
  loadout[kind] = id;
  store.set('fps.loadout', JSON.stringify(loadout));
  markChosen();
  sfx.click();
  const now = performance.now();
  if (kind === 'knife') {
    // 刀只是外观，随时生效
    for (const vm of Object.values(knifeModels)) resetInspect(vm);
    if (me.slot === 'melee') me.twirlStart = now; // 换了刀，拿在手上就转一下
    updateAmmo();
    $('buy-note').textContent = '';
    return;
  }
  if (!inGame) return;
  if (me.alive && now - me.spawnAt < BUY_WINDOW_MS) {
    if (me.slot === kind) me.prevVM = curVM();
    me.equip[kind] = id;
    me.ammo[id] = WEAPON_STATS[id].mag;
    if (me.slot === kind) {
      me.drawUntil = now + DRAW_MS;
      me.reloadUntil = 0;
    }
    updateAmmo();
    $('buy-note').textContent = '已换上。';
  } else {
    $('buy-note').textContent = '复活 10 秒后换武器，下次复活生效。';
  }
}

function toggleBuy() {
  if ($('buy').hidden) openBuy();
  else closeBuy(true);
}

function openBuy() {
  $('buy-note').textContent = inGame && me.alive && performance.now() - me.spawnAt < BUY_WINDOW_MS
    ? '复活 10 秒内换武器立即生效。' : (inGame ? '现在换武器，下次复活生效（刀的外观随时生效）。' : '');
  $('buy').hidden = false;
  $('pause').hidden = true;
  if (document.pointerLockElement) document.exitPointerLock();
}

function closeBuy(relock) {
  $('buy').hidden = true;
  if (!inGame) return;
  if (relock) lock();
  if (!locked) $('pause').hidden = false;
}

buildBuyMenu();
$('buy-close').addEventListener('click', () => closeBuy(true));
$('open-buy').addEventListener('click', openBuy);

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
    $('buy').hidden = true;
  } else {
    mouseDown = false;
    me.adsHeld = false;
    keys.clear();
    if (chatOpen) closeChat();
    if (inGame && $('buy').hidden) $('pause').hidden = false;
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
  const now = performance.now();
  if (e.button === 0) {
    mouseDown = true;
    me.clickAt = now;
  }
  if (e.button === 2) {
    me.adsHeld = true;
    if (me.slot === 'melee') meleeAttack(true, now);
  }
});
// 滚轮切枪；游戏中屏蔽 Ctrl+滚轮 缩放网页
let lastWheel = 0;
document.addEventListener('wheel', (e) => {
  if (!inGame) return;
  e.preventDefault();
  if (!locked || Math.abs(e.deltaY) < 1) return;
  const now = performance.now();
  if (now - lastWheel < 120) return;
  lastWheel = now;
  cycleSlot(e.deltaY > 0 ? 1 : -1);
}, { passive: false });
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

// 游戏里用到的键：全屏时用 Keyboard Lock 接管，避免 Ctrl+W 等快捷键关掉网页
const GAME_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyC', 'KeyR', 'KeyB', 'KeyY', 'KeyT', 'Space', 'Tab',
  'ControlLeft', 'ControlRight', 'Digit1', 'Digit2', 'Digit3', 'CapsLock', 'ShiftLeft'];

document.addEventListener('keydown', (e) => {
  if (chatOpen) return;
  if (e.code === 'KeyB' && !e.repeat && (inGame || !$('buy').hidden)) {
    e.preventDefault();
    toggleBuy();
    return;
  }
  if (!$('buy').hidden && e.code === 'Escape') {
    closeBuy(false);
    return;
  }
  if (!inGame) return;
  if (e.code === 'Tab') {
    e.preventDefault();
    $('scoreboard').hidden = false;
    renderScores();
  }
  if (!locked) return;
  // 屏蔽 Ctrl+S / Ctrl+D 等浏览器快捷键（Ctrl+W 只能靠全屏键盘锁定）
  if (e.ctrlKey || GAME_KEYS.includes(e.code)) e.preventDefault();
  keys.add(e.code);
  if (e.repeat) return;
  const now = performance.now();
  if (e.code === 'KeyR') startReload(now);
  if (e.code === 'KeyY') startInspect(now);
  if (e.code === 'Digit1') switchSlot('primary', now);
  if (e.code === 'Digit2') switchSlot('secondary', now);
  if (e.code === 'Digit3') switchSlot('melee', now);
  if (e.code === 'KeyT' || e.code === 'Enter') {
    e.preventDefault();
    openChat();
  }
});
document.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  if (e.code === 'Tab' && !intermission) $('scoreboard').hidden = true;
});
// 游戏中关闭/刷新网页前先确认（防止误按 Ctrl+W）
window.addEventListener('beforeunload', (e) => {
  if (!inGame) return;
  e.preventDefault();
  e.returnValue = '';
});
window.addEventListener('blur', () => { keys.clear(); mouseDown = false; });

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  gunCamera.aspect = camera.aspect;
  gunCamera.updateProjectionMatrix();
  applyQuality(quality);
});

// ---------- 自瞄（按住 Caps Lock） ----------
// 在看得见的人里，挑离准心角度最近的，镜头快速转过去对准胸口
const tmpPose = new THREE.Vector3();
const TWIRL_MS = 750; // 掏刀转刀的时长（纯动作，不影响出刀）
let aimTarget = null;
function autoAim(dt) {
  aimTarget = null;
  if (!keys.has('CapsLock') || !me.alive || !locked || chatOpen) return;
  const eye = camera.position;
  const fx = -Math.sin(me.yaw) * Math.cos(me.pitch);
  const fy = Math.sin(me.pitch);
  const fz = -Math.cos(me.yaw) * Math.cos(me.pitch);
  let best = AIM_MAX_ANGLE;
  let goal = null;
  for (const r of remotes.values()) {
    if (!r.alive) continue;
    const tx = r.pos.x - eye.x;
    const ty = r.pos.y + r.height * 0.68 - eye.y;
    const tz = r.pos.z - eye.z;
    const d = Math.hypot(tx, ty, tz);
    if (d < 0.5) continue;
    const dir = [tx / d, ty / d, tz / d];
    if (rayMap([eye.x, eye.y, eye.z], dir, d) < d - 0.4) continue; // 被墙挡住
    const ang = Math.acos(Math.max(-1, Math.min(1, dir[0] * fx + dir[1] * fy + dir[2] * fz)));
    if (ang < best) {
      best = ang;
      goal = { yaw: Math.atan2(-tx, -tz), pitch: Math.atan2(ty, Math.hypot(tx, tz)) };
      aimTarget = r;
    }
  }
  if (!goal) return;
  const k = 1 - Math.exp(-dt * 22);
  let dy = goal.yaw - me.yaw;
  dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  me.yaw += dy * k;
  me.pitch += (goal.pitch - me.pitch) * k;
  me.recoil = 0;
}

// ---------- 主循环 ----------
let last = performance.now();
let lastSend = 0;
let lastStateKey = '';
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
      me.ammo[me.reloadWeapon] = WEAPON_STATS[me.reloadWeapon].mag;
      updateAmmo();
    }
    autoAim(frameDt);
    const st = curStats();
    if (st.slot === 'melee') {
      if (mouseDown) meleeAttack(false, now);
    } else if (st.auto) {
      if (mouseDown) tryFire(now);
    } else if (me.clickAt && now - me.clickAt < 200) {
      // 半自动：每按一下打一发；冷却中按下的会在 200ms 内补发
      if (tryFire(now)) me.clickAt = 0;
    }
    me.bloom = Math.max(0, me.bloom - 0.05 * (1 / 60));

    if (me.alive && now - lastSend >= SEND_MS) {
      // 只在位置/朝向/姿势/武器变化时发送，静止时每 0.5 秒发一次保活（省 Cloudflare 免费额度）
      const state = { t: 's', p: [r3(me.pos.x), r3(me.pos.y), r3(me.pos.z)], r: [r3(me.yaw), r3(me.pitch)], c: (me.crouch ? 1 : 0) | (me.reloadUntil > now ? 2 : 0), w: curWeaponId() };
      const key = JSON.stringify(state);
      if (key !== lastStateKey || now - lastSend >= KEEPALIVE_MS) {
        lastSend = now;
        lastStateKey = key;
        send(state);
      }
    }
    if (now - lastPing > 2000) {
      lastPing = now;
      send({ t: 'ping', c: now });
    }

    if (!me.alive && !intermission) {
      // 死亡视角：慢慢下沉
      camera.position.y = Math.max(me.pos.y + 0.3, camera.position.y - 0.02);
    } else {
      me.eye += ((me.crouch ? CROUCH_EYE : EYE) - me.eye) * Math.min(1, frameDt * 14);
      camera.position.set(me.pos.x, me.pos.y + me.eye, me.pos.z);
    }
    camera.rotation.set(me.pitch, me.yaw, 0);

    // 开镜：右键按住；换弹/死亡/拉栓时自动退镜；刀没有开镜
    const adsTarget = me.adsHeld && me.alive && locked && st.slot !== 'melee'
      && !(me.reloadUntil > now) && now >= me.adsBlockUntil && now >= me.drawUntil ? 1 : 0;
    me.ads += (adsTarget - me.ads) * Math.min(1, frameDt * 14);
    if (Math.abs(me.ads - adsTarget) < 0.001) me.ads = adsTarget;
    if (me.ads > 0.2) me.inspectStart = 0;
    const fov = HIP_FOV + ((st.adsFov || HIP_FOV) - HIP_FOV) * me.ads;
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
      gunCamera.fov = 60 - 15 * me.ads;
      gunCamera.updateProjectionMatrix();
    }
    const scoped = st.scope && me.ads > 0.7;
    $('scope').hidden = !scoped;
    $('crosshair').style.opacity = String(st.slot === 'melee' ? 0.6 : 1 - me.ads);

    const rt = now - interpMs;
    for (const r of remotes.values()) r.update(rt, now, frameDt);

    // 武器模型：走路晃动 + 后坐力 + 换弹 / 切枪 / 检视 / 挥刀动画
    // 切枪前 35% 的时间显示旧武器往下收，之后新武器抬上来
    const drawK = me.drawUntil > now ? 1 - (me.drawUntil - now) / DRAW_MS : 1;
    const lowering = drawK < 0.35 && me.prevVM && me.prevVM !== curVM();
    const vm = lowering ? me.prevVM : curVM();
    for (const m of [...Object.values(viewmodels), ...Object.values(knifeModels)]) m.group.visible = m === vm && me.alive && !scoped;
    const horiz = Math.hypot(me.vel.x, me.vel.z);
    if (me.onGround) bob += horiz * 0.016;
    me.kick = Math.max(0, me.kick - 0.15);
    const reloading = me.reloadUntil > now;
    const reloadMs = reloading ? WEAPON_STATS[me.reloadWeapon].reload : 1;
    const sway = 0.012 * (horiz / WALK) * (1 - me.ads * 0.8);
    const pos = tmpPose.copy(vm.rest);
    if (vm.kind === 'gun') pos.lerp(vm.ads, me.ads);
    const rot = { x: me.kick * 0.08, y: 0, z: 0 };
    pos.x += Math.sin(bob) * sway;
    pos.y += Math.abs(Math.cos(bob)) * sway;
    pos.z += me.kick * (0.06 - me.ads * 0.035);
    if (vm.kind === 'gun') {
      if (reloading && !lowering) applyReload(vm, 1 - (me.reloadUntil - now) / reloadMs, pos, rot);
      else setReloadParts(vm, null);
      const bolt = applyAction(vm, now - me.lastFire);
      rot.x += bolt * 0.08;
    }
    if (drawK < 1) {
      if (lowering) applyDraw(vm, drawK / 0.35, true, pos, rot);
      else applyDraw(vm, (drawK - 0.35) / 0.65, false, pos, rot);
    }
    if (me.inspectStart) {
      const t = (now - me.inspectStart) / inspectDuration();
      if (t >= 1) {
        me.inspectStart = 0;
        resetInspect(vm);
      } else {
        applyInspect(vm, t, pos, rot);
      }
    } else if (vm.kind === 'knife') {
      const tk = me.twirlStart ? (now - me.twirlStart) / TWIRL_MS : 1;
      if (tk >= 0 && tk < 1) applyKnifeDraw(vm, tk, pos, rot);
      else {
        if (tk >= 1) me.twirlStart = 0;
        resetInspect(vm);
      }
    }
    if (me.meleeStart && vm.kind === 'knife') {
      const t = (now - me.meleeStart) / (me.meleeHeavy ? 650 : 380);
      if (t >= 1) me.meleeStart = 0;
      else applyMelee(me.meleeHeavy, t, pos, rot, me.meleeAlt, vm.type);
    }
    vm.group.position.copy(pos);
    vm.group.rotation.set(rot.x, rot.y, rot.z);
    updateArms(vm);
    if (vm.flash && vm.flash.visible && now - me.lastFire > 45) vm.flash.visible = false;
    if (muzzleLight.intensity && now - me.lastFire > 50) muzzleLight.intensity = 0;

    const bar = $('reload-bar');
    bar.classList.toggle('on', reloading);
    if (reloading) bar.firstElementChild.style.width = `${(1 - (me.reloadUntil - now) / reloadMs) * 100}%`;

    const gap = 4 + currentSpread() * 260;
    $('crosshair').style.setProperty('--gap', `${gap.toFixed(1)}px`);
  } else {
    // 菜单背景：镜头绕场缓慢旋转
    const a = now * 0.00005;
    camera.position.set(Math.sin(a) * 34, 16, Math.cos(a) * 34);
    camera.lookAt(0, 0, 0);
    for (const m of [...Object.values(viewmodels), ...Object.values(knifeModels)]) m.group.visible = false;
    updateArms(null);
    $('scope').hidden = true;
  }

  sky.position.copy(camera.position);
  updateEffects(now);
  post.render(scene, camera, gunScene, gunCamera, now);
}
requestAnimationFrame(frame);

function r3(n) { return Math.round(n * 1000) / 1000; }
