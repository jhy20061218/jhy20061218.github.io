// 后期处理管线（自己写的，不依赖 three 的 addons）：
//   场景 → HDR 渲染目标（MSAA + 深度纹理）
//   → SSAO（半分辨率，深度重建法线，双边模糊）
//   → 合成：AO + 高度雾/大气散射 → 第一人称枪模叠加
//   → 泛光（亮部提取 + 多级降采样/升采样）
//   → 最终：ACES 色调映射、调色、暗角、色差、胶片颗粒、锐化 → 屏幕
import * as THREE from './vendor/three.module.min.js';

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

function pass(frag, uniforms, extra = {}) {
  return new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: frag, uniforms,
    depthTest: false, depthWrite: false, toneMapped: false, ...extra,
  });
}

function rt(w, h, opts = {}) {
  return new THREE.WebGLRenderTarget(w, h, {
    type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    depthBuffer: false, generateMipmaps: false, ...opts,
  });
}

// 公共：从深度纹理还原视空间位置
const DEPTH_FN = `
  uniform sampler2D tDepth; uniform mat4 projInv;
  vec3 viewPos(vec2 uv){
    float d = texture2D(tDepth, uv).x;
    vec4 p = projInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
    return p.xyz / p.w;
  }`;

const SSAO_FRAG = `
  varying vec2 vUv; ${DEPTH_FN}
  uniform mat4 proj; uniform vec2 texel; uniform float radius; uniform float intensity; uniform float frame;
  #define SAMPLES __N__
  float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
  void main(){
    float d = texture2D(tDepth, vUv).x;
    if (d >= 1.0) { gl_FragColor = vec4(1.0); return; }
    vec3 P = viewPos(vUv);
    // 用左右/上下两侧里深度更接近的一侧算法线，边缘不会出黑框
    // 取隔两个像素的点：远处地面上相邻像素的深度差很小，量化误差会让法线一行一行地抖，算出横条纹
    vec3 pr = viewPos(vUv + vec2(2.0 * texel.x, 0.0)); vec3 pl = viewPos(vUv - vec2(2.0 * texel.x, 0.0));
    vec3 pu = viewPos(vUv + vec2(0.0, 2.0 * texel.y)); vec3 pd = viewPos(vUv - vec2(0.0, 2.0 * texel.y));
    vec3 dx = abs(pr.z - P.z) < abs(P.z - pl.z) ? pr - P : P - pl;
    vec3 dy = abs(pu.z - P.z) < abs(P.z - pd.z) ? pu - P : P - pd;
    vec3 N = normalize(cross(dx, dy));
    // 屏幕上的采样半径（米 → 像素）
    float sr = radius * proj[1][1] * 0.5 / -P.z;
    sr = min(sr, 0.12);
    float rot = ign(gl_FragCoord.xy + frame * 5.588238) * 6.2831853;
    float ao = 0.0;
    for (int i = 0; i < SAMPLES; i++) {
      float t = (float(i) + 0.5) / float(SAMPLES);
      float a = rot + float(i) * 2.39996;
      vec2 off = vec2(cos(a) * texel.x / texel.y, sin(a)) * sr * sqrt(t);
      vec3 v = viewPos(vUv + off) - P;
      float len = length(v);
      // 与尺度无关的遮挡：采样点相对法线的仰角越高、离得越近，遮挡越强
      // 阈值随距离变大：平地上因为深度精度产生的微小起伏不算遮挡
      float occ = max(0.0, dot(v / max(len, 1e-4), N) - (0.15 + 0.012 * -P.z));
      ao += occ * (1.0 - smoothstep(radius * 0.5, radius, len)) * smoothstep(0.0, 0.03 + 0.004 * -P.z, len);
    }
    ao = ao / float(SAMPLES) * intensity;
    float vis = clamp(1.0 - ao, 0.0, 1.0);
    // 远处淡出（远处靠雾，不需要）
    vis = mix(vis, 1.0, smoothstep(45.0, 80.0, -P.z));
    gl_FragColor = vec4(vis, vis, vis, 1.0);
  }`;

// 双边模糊（按深度加权，不把 AO 糊到物体轮廓外）
const BLUR_FRAG = `
  varying vec2 vUv; uniform sampler2D tAO; uniform sampler2D tDepth; uniform vec2 dir; uniform float near; uniform float far;
  float lin(float d){ float z = d * 2.0 - 1.0; return 2.0 * near * far / (far + near - z * (far - near)); }
  void main(){
    float z0 = lin(texture2D(tDepth, vUv).x);
    float s = 0.0, w = 0.0;
    for (int i = -4; i <= 4; i++) {
      vec2 uv = vUv + dir * float(i);
      float z = lin(texture2D(tDepth, uv).x);
      float wt = exp(-float(i * i) * 0.08) * max(0.0, 1.0 - abs(z - z0) / (0.04 * z0 + 0.05));
      s += texture2D(tAO, uv).r * wt; w += wt;
    }
    float v = w > 0.0 ? s / w : 1.0;
    gl_FragColor = vec4(v, v, v, 1.0);
  }`;

// 合成：AO + 大气（高度雾，朝太阳方向的散射更亮更暖）
const COMPOSE_FRAG = `
  varying vec2 vUv; ${DEPTH_FN}
  uniform sampler2D tColor; uniform sampler2D tAO; uniform float aoOn;
  uniform mat4 camWorld; uniform vec3 camPos; uniform vec3 sunDir;
  uniform vec3 fogColor; uniform vec3 sunFog; uniform float fogDensity; uniform float fogHeight;
  void main(){
    vec3 c = texture2D(tColor, vUv).rgb;
    float d = texture2D(tDepth, vUv).x;
    if (d < 1.0) {
      float ao = aoOn > 0.5 ? texture2D(tAO, vUv).r : 1.0;
      c *= ao;
      vec3 vp = viewPos(vUv);
      vec3 wp = (camWorld * vec4(vp, 1.0)).xyz;
      vec3 ray = wp - camPos;
      float dist = length(ray);
      vec3 rd = ray / dist;
      // 解析积分的指数高度雾
      float h0 = camPos.y / fogHeight;
      float k = rd.y * dist / fogHeight;
      float integ = abs(k) > 1e-3 ? exp(-h0) * (1.0 - exp(-k)) / k : exp(-h0);
      float fog = 1.0 - exp(-fogDensity * dist * integ);
      fog = clamp(fog + smoothstep(90.0, 160.0, dist), 0.0, 1.0);
      float sunAmt = pow(max(dot(rd, sunDir), 0.0), 8.0);
      vec3 fc = mix(fogColor, sunFog, sunAmt);
      c = mix(c, fc, fog);
    }
    gl_FragColor = vec4(c, 1.0);
  }`;

// 泛光：亮部提取（软阈值）
const BRIGHT_FRAG = `
  varying vec2 vUv; uniform sampler2D tColor; uniform vec2 texel; uniform float threshold;
  void main(){
    vec3 c = vec3(0.0);
    c += texture2D(tColor, vUv + texel * vec2(-1.0, -1.0)).rgb;
    c += texture2D(tColor, vUv + texel * vec2( 1.0, -1.0)).rgb;
    c += texture2D(tColor, vUv + texel * vec2(-1.0,  1.0)).rgb;
    c += texture2D(tColor, vUv + texel * vec2( 1.0,  1.0)).rgb;
    c *= 0.25;
    c = min(c, vec3(30.0));
    float br = max(c.r, max(c.g, c.b));
    float knee = threshold * 0.5;
    float soft = clamp(br - threshold + knee, 0.0, 2.0 * knee);
    soft = soft * soft / (4.0 * knee + 1e-4);
    float w = max(soft, br - threshold) / max(br, 1e-4);
    gl_FragColor = vec4(c * w, 1.0);
  }`;

// 双 Kawase 降采样 / 升采样
const DOWN_FRAG = `
  varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 texel;
  void main(){
    vec3 s = texture2D(tSrc, vUv).rgb * 4.0;
    s += texture2D(tSrc, vUv - texel).rgb;
    s += texture2D(tSrc, vUv + texel).rgb;
    s += texture2D(tSrc, vUv + vec2(texel.x, -texel.y)).rgb;
    s += texture2D(tSrc, vUv - vec2(texel.x, -texel.y)).rgb;
    gl_FragColor = vec4(s / 8.0, 1.0);
  }`;
const UP_FRAG = `
  varying vec2 vUv; uniform sampler2D tSrc; uniform sampler2D tBase; uniform vec2 texel;
  void main(){
    vec3 s = texture2D(tSrc, vUv + vec2(-texel.x * 2.0, 0.0)).rgb;
    s += texture2D(tSrc, vUv + vec2(-texel.x, texel.y)).rgb * 2.0;
    s += texture2D(tSrc, vUv + vec2(0.0, texel.y * 2.0)).rgb;
    s += texture2D(tSrc, vUv + vec2(texel.x, texel.y)).rgb * 2.0;
    s += texture2D(tSrc, vUv + vec2(texel.x * 2.0, 0.0)).rgb;
    s += texture2D(tSrc, vUv + vec2(texel.x, -texel.y)).rgb * 2.0;
    s += texture2D(tSrc, vUv + vec2(0.0, -texel.y * 2.0)).rgb;
    s += texture2D(tSrc, vUv + vec2(-texel.x, -texel.y)).rgb * 2.0;
    gl_FragColor = vec4(s / 12.0 + texture2D(tBase, vUv).rgb, 1.0);
  }`;

const FINAL_FRAG = `
  varying vec2 vUv; uniform sampler2D tColor; uniform sampler2D tBloom; uniform vec2 texel;
  uniform float exposure; uniform float bloom; uniform float time; uniform float sharpen; uniform float vignette;
  uniform float hurt;
  // ACES（Stephen Hill 的拟合版本，与 three 内置一致）
  vec3 RRTAndODTFit(vec3 v){ vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
  vec3 aces(vec3 c){
    const mat3 ACESIn = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
    const mat3 ACESOut = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
    c *= 1.0 / 0.6; c = ACESIn * c; c = RRTAndODTFit(c); c = ACESOut * c; return clamp(c, 0.0, 1.0);
  }
  vec3 toSRGB(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
  float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  void main(){
    vec2 cc = vUv - 0.5;
    float r2 = dot(cc, cc);
    // 轻微色差：只在画面边缘
    vec2 ca = cc * r2 * 0.012;
    vec3 c;
    c.r = texture2D(tColor, vUv - ca).r;
    c.g = texture2D(tColor, vUv).g;
    c.b = texture2D(tColor, vUv + ca).b;
    // 锐化（对比自适应的简化版）
    vec3 nb = texture2D(tColor, vUv + vec2(texel.x, 0.0)).rgb + texture2D(tColor, vUv - vec2(texel.x, 0.0)).rgb
            + texture2D(tColor, vUv + vec2(0.0, texel.y)).rgb + texture2D(tColor, vUv - vec2(0.0, texel.y)).rgb;
    c = max(c + (c - nb * 0.25) * sharpen, 0.0);
    c += texture2D(tBloom, vUv).rgb * bloom;
    c *= exposure;
    c = aces(c);
    // 调色：暗部偏冷、亮部偏暖，略提饱和与对比
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(vec3(l), c, 1.12);
    c += vec3(-0.012, 0.0, 0.018) * (1.0 - l) + vec3(0.02, 0.008, -0.018) * l;
    c = clamp(c, 0.0, 1.0);
    c = mix(c, c * c * (3.0 - 2.0 * c), 0.22);
    // 受伤时画面四周泛红
    float edge = smoothstep(0.1, 0.55, r2 * 2.0);
    c = mix(c, vec3(0.55, 0.02, 0.02), edge * hurt * 0.6);
    // 暗角
    c *= 1.0 - vignette * smoothstep(0.15, 0.75, r2 * 2.0);
    c = toSRGB(c);
    // 胶片颗粒（在 sRGB 空间里加，暗部更明显一点）
    float g = hash(vUv * 1000.0 + fract(time) * 97.0) - 0.5;
    c += g * 0.028 * (1.0 - l * 0.6);
    gl_FragColor = vec4(c, 1.0);
  }`;

export class PostFX {
  constructor(renderer) {
    this.renderer = renderer;
    this.enabled = false;
    this.aoOn = true;
    this.aoSamples = 12;
    this.hurt = 0;
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadScene = new THREE.Scene();
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
    this.size = new THREE.Vector2();
    this.samples = -1;
    this.targets = null;
    this.sunDir = new THREE.Vector3(0, 1, 0);
    this.fogColor = new THREE.Color(0xcfe0f0);
    this.sunFog = new THREE.Color(0xffe2b8);
    this.fogDensity = 0.0055;
    this.fogHeight = 12;
    this.debug = '';

    const projInv = { value: new THREE.Matrix4() };
    this.u = {
      ssao: {
        tDepth: { value: null }, projInv, proj: { value: new THREE.Matrix4() }, texel: { value: new THREE.Vector2() },
        radius: { value: 1.2 }, intensity: { value: 3.2 }, frame: { value: 0 },
      },
      blur: { tAO: { value: null }, tDepth: { value: null }, dir: { value: new THREE.Vector2() }, near: { value: 0.05 }, far: { value: 400 } },
      compose: {
        tColor: { value: null }, tAO: { value: null }, tDepth: { value: null }, projInv, aoOn: { value: 1 },
        camWorld: { value: new THREE.Matrix4() }, camPos: { value: new THREE.Vector3() }, sunDir: { value: this.sunDir },
        fogColor: { value: this.fogColor }, sunFog: { value: this.sunFog },
        fogDensity: { value: this.fogDensity }, fogHeight: { value: this.fogHeight },
      },
      bright: { tColor: { value: null }, texel: { value: new THREE.Vector2() }, threshold: { value: 1.6 } },
      final: {
        tColor: { value: null }, tBloom: { value: null }, texel: { value: new THREE.Vector2() },
        exposure: { value: 1.0 }, bloom: { value: 0.16 }, time: { value: 0 }, sharpen: { value: 0.25 }, vignette: { value: 0.32 },
        hurt: { value: 0 },
      },
    };
    this.buildSSAO();
    this.mBlur = pass(BLUR_FRAG, this.u.blur);
    this.mCompose = pass(COMPOSE_FRAG, this.u.compose);
    this.mBright = pass(BRIGHT_FRAG, this.u.bright);
    this.mDown = pass(DOWN_FRAG, { tSrc: { value: null }, texel: { value: new THREE.Vector2() } });
    this.mUp = pass(UP_FRAG, { tSrc: { value: null }, tBase: { value: null }, texel: { value: new THREE.Vector2() } });
    this.mFinal = pass(FINAL_FRAG, this.u.final);
  }

  buildSSAO() {
    if (this.mSSAO) this.mSSAO.dispose();
    this.mSSAO = pass(SSAO_FRAG.replace('__N__', String(this.aoSamples)), this.u.ssao);
  }

  configure({ enabled, ao, aoSamples }) {
    this.enabled = enabled;
    this.aoOn = ao;
    if (aoSamples && aoSamples !== this.aoSamples) { this.aoSamples = aoSamples; this.buildSSAO(); }
    if (!enabled) this.dispose();
  }

  dispose() {
    if (!this.targets) return;
    for (const t of Object.values(this.targets)) {
      if (Array.isArray(t)) t.forEach((x) => x.dispose()); else if (t && t.dispose) t.dispose();
    }
    this.targets = null;
  }

  ensure() {
    const r = this.renderer;
    r.getDrawingBufferSize(this.size);
    const w = Math.max(1, this.size.x);
    const h = Math.max(1, this.size.y);
    // 像素比很高时本身就是超采样，不再开 MSAA，省显存
    const samples = r.getPixelRatio() >= 1.75 ? 0 : 4;
    if (this.targets && this.targets.w === w && this.targets.h === h && this.samples === samples) return;
    this.dispose();
    this.samples = samples;
    const depthTexture = new THREE.DepthTexture(w, h);
    depthTexture.type = THREE.FloatType; // 32 位浮点深度：远处地面不会因为精度不够出现条纹
    const scene = rt(w, h, { depthBuffer: true, depthTexture, samples });
    const hdr = rt(w, h, { depthBuffer: true, samples });
    const hw = Math.max(1, w >> 1);
    const hh = Math.max(1, h >> 1);
    const aoA = rt(hw, hh, { type: THREE.UnsignedByteType });
    const aoB = rt(hw, hh, { type: THREE.UnsignedByteType });
    const mips = [];
    let mw = hw;
    let mh = hh;
    for (let i = 0; i < 6; i++) {
      mips.push(rt(Math.max(1, mw), Math.max(1, mh)));
      mw >>= 1; mh >>= 1;
    }
    const ups = mips.slice(0, -1).map((m) => rt(m.width, m.height));
    this.targets = { scene, hdr, aoA, aoB, mips, ups, w, h };
  }

  blit(mat, target) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quadScene, this.quadCam);
  }

  render(scene, camera, gunScene, gunCamera, time) {
    const r = this.renderer;
    if (!this.enabled) {
      r.setRenderTarget(null);
      r.clear();
      r.render(scene, camera);
      r.clearDepth();
      r.render(gunScene, gunCamera);
      return;
    }
    this.ensure();
    const T = this.targets;
    const u = this.u;

    // 1. 场景 → HDR
    r.setRenderTarget(T.scene);
    r.clear();
    r.render(scene, camera);

    // 2. SSAO（半分辨率）
    camera.updateMatrixWorld();
    u.ssao.projInv.value.copy(camera.projectionMatrixInverse);
    if (this.aoOn) {
      u.ssao.tDepth.value = T.scene.depthTexture;
      u.ssao.proj.value.copy(camera.projectionMatrix);
      u.ssao.texel.value.set(1 / T.aoA.width, 1 / T.aoA.height);
      u.ssao.frame.value = (u.ssao.frame.value + 1) % 64;
      this.blit(this.mSSAO, T.aoA);
      u.blur.tDepth.value = T.scene.depthTexture;
      u.blur.near.value = camera.near;
      u.blur.far.value = camera.far;
      u.blur.tAO.value = T.aoA.texture;
      u.blur.dir.value.set(1 / T.aoA.width, 0);
      this.blit(this.mBlur, T.aoB);
      u.blur.tAO.value = T.aoB.texture;
      u.blur.dir.value.set(0, 1 / T.aoA.height);
      this.blit(this.mBlur, T.aoA);
    }

    // 3. 合成 AO + 雾 → hdr，再把枪模画在上面
    const c = u.compose;
    c.tColor.value = T.scene.texture;
    c.tAO.value = T.aoA.texture;
    c.tDepth.value = T.scene.depthTexture;
    c.aoOn.value = this.aoOn ? 1 : 0;
    c.camWorld.value.copy(camera.matrixWorld);
    c.camPos.value.setFromMatrixPosition(camera.matrixWorld);
    c.fogDensity.value = this.fogDensity;
    c.fogHeight.value = this.fogHeight;
    r.setRenderTarget(T.hdr);
    r.clear();
    this.quad.material = this.mCompose;
    r.render(this.quadScene, this.quadCam);
    r.clearDepth();
    r.render(gunScene, gunCamera);

    // 4. 泛光
    u.bright.tColor.value = T.hdr.texture;
    u.bright.texel.value.set(0.5 / T.w, 0.5 / T.h);
    this.blit(this.mBright, T.mips[0]);
    for (let i = 1; i < T.mips.length; i++) {
      this.mDown.uniforms.tSrc.value = T.mips[i - 1].texture;
      this.mDown.uniforms.texel.value.set(1 / T.mips[i - 1].width, 1 / T.mips[i - 1].height);
      this.blit(this.mDown, T.mips[i]);
    }
    let src = T.mips[T.mips.length - 1];
    for (let i = T.ups.length - 1; i >= 0; i--) {
      this.mUp.uniforms.tSrc.value = src.texture;
      this.mUp.uniforms.tBase.value = T.mips[i].texture;
      this.mUp.uniforms.texel.value.set(0.5 / src.width, 0.5 / src.height);
      this.blit(this.mUp, T.ups[i]);
      src = T.ups[i];
    }

    if (this.debug === 'ao') {
      if (!this.mCopy) this.mCopy = pass('varying vec2 vUv; uniform sampler2D t; void main(){ gl_FragColor = vec4(texture2D(t, vUv).rgb, 1.0); }', { t: { value: null } });
      this.mCopy.uniforms.t.value = T.aoA.texture;
      this.blit(this.mCopy, null);
      return;
    }
    // 5. 最终输出
    const f = u.final;
    f.tColor.value = T.hdr.texture;
    f.tBloom.value = src.texture;
    f.texel.value.set(1 / T.w, 1 / T.h);
    f.time.value = time * 0.001;
    f.exposure.value = r.toneMappingExposure;
    f.hurt.value = this.hurt;
    this.blit(this.mFinal, null);
  }
}
