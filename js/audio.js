// 用 WebAudio 合成音效；脚步声用真实录音（Kenney Impact Sounds，CC0）再加工

let ctx = null;
let noise = null;
let master = null;

function ensure() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.55;
    master.connect(ctx.destination);
    const len = Math.floor(ctx.sampleRate * 0.7);
    noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    loadSteps();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

export function unlock() { ensure(); }

function out(pan) {
  if (pan && ctx.createStereoPanner) {
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    p.connect(master);
    return p;
  }
  return master;
}

function env(gainNode, t, peak, decay) {
  gainNode.gain.setValueAtTime(0.0001, t);
  gainNode.gain.exponentialRampToValueAtTime(peak, t + 0.004);
  gainNode.gain.exponentialRampToValueAtTime(0.0001, t + decay);
}

// 每把枪的音色：lp 起始亮度、thump 低频冲击、decay 尾音长度、gain 响度
const TONES = {
  rifle: { lp: 5200, thump: 150, decay: 0.16, gain: 0.9 },
  smg: { lp: 6500, thump: 190, decay: 0.11, gain: 0.72 },
  shotgun: { lp: 3600, thump: 90, decay: 0.34, gain: 1.15 },
  sniper: { lp: 7200, thump: 75, decay: 0.5, gain: 1.25 },
  lmg: { lp: 4600, thump: 125, decay: 0.19, gain: 0.95 },
  pistol: { lp: 6200, thump: 210, decay: 0.12, gain: 0.72 },
  revolver: { lp: 5000, thump: 105, decay: 0.3, gain: 1.05 },
};

export function shot(vol = 1, pan = 0, w = 'rifle') {
  if (!ensure() || vol <= 0.01) return;
  const tone = TONES[w] || TONES.rifle;
  const t = ctx.currentTime;
  const dest = out(pan);
  vol *= tone.gain;

  const src = ctx.createBufferSource();
  src.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.setValueAtTime(tone.lp * Math.max(0.35, Math.min(1, vol)), t);
  f.frequency.exponentialRampToValueAtTime(500, t + tone.decay * 0.9);
  const g = ctx.createGain();
  env(g, t, 0.9 * vol, tone.decay);
  src.connect(f).connect(g).connect(dest);
  src.start(t);
  src.stop(t + tone.decay + 0.05);

  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(tone.thump, t);
  o.frequency.exponentialRampToValueAtTime(40, t + 0.09);
  const g2 = ctx.createGain();
  env(g2, t, 0.8 * vol, 0.1);
  o.connect(g2).connect(dest);
  o.start(t);
  o.stop(t + 0.12);
}

// 挥刀的“嗖”
export function swing(vol = 0.5, pan = 0, heavy = false) {
  if (!ensure() || vol <= 0.01) return;
  const t = ctx.currentTime;
  const dur = heavy ? 0.24 : 0.17;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = 2;
  f.frequency.setValueAtTime(700, t);
  f.frequency.exponentialRampToValueAtTime(heavy ? 1800 : 3200, t + dur * 0.6);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol * 1.6, t + dur * 0.45);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(out(pan));
  src.start(t, Math.random() * 0.3);
  src.stop(t + dur + 0.02);
}

// 刀砍中人的闷响
export function stab() {
  if (!ensure()) return;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 900;
  const g = ctx.createGain();
  env(g, t, 1.0, 0.12);
  src.connect(f).connect(g).connect(master);
  src.start(t);
  src.stop(t + 0.15);
  beep(180, 0, 0.06, 0.12, 'triangle');
}

// 切枪 / 检视的金属咔哒声
export function click(vol = 0.25) {
  if (!ensure()) return;
  beep(1800 + Math.random() * 400, 0, 0.025, vol * 0.4);
  beep(900, 0.05, 0.03, vol * 0.3);
}

// 脚步声：预先合成几种“鞋跟 + 鞋尖”两段式的踩地声（类似硬底鞋踩水泥地），
// 播放时随机挑一个、微调音高，避免听起来像机器重复。
let stepBufs = null;
let lastStep = -1;

function makeSteps() {
  const sr = ctx.sampleRate;
  const bufs = [];
  for (let v = 0; v < 8; v++) {
    const len = Math.floor(sr * 0.3);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const impact = (start, amp, bright, thumpHz) => {
      const s0 = Math.floor(start * sr);
      const a = 1 - Math.exp((-2 * Math.PI * bright) / sr);
      const n = Math.floor(0.1 * sr);
      let lp = 0;
      for (let i = 0; i < n && s0 + i < len; i++) {
        const t = i / sr;
        const att = Math.min(1, t / 0.0012);
        const crack = att * Math.exp(-t / 0.009); // 鞋底拍地的脆响
        const body = att * Math.exp(-t / 0.03); // 地面的闷响
        const x = Math.random() * 2 - 1;
        lp += a * (x - lp);
        let smp = lp * crack * 1.8 + x * crack * 0.22;
        smp += Math.sin(2 * Math.PI * thumpHz * t * (1 - t * 3)) * body * 0.6;
        if (Math.random() < 0.025) smp += (Math.random() * 2 - 1) * 0.45 * Math.exp(-t / 0.04); // 砂砾摩擦
        d[s0 + i] += smp * amp;
      }
    };
    const bright = 1600 + Math.random() * 1800;
    const thump = 140 + Math.random() * 70;
    impact(0, 1, bright, thump); // 鞋跟
    impact(0.045 + Math.random() * 0.035, 0.45 + Math.random() * 0.25, bright * 1.4, thump * 1.25); // 鞋尖
    // 去直流 + 归一化
    const k = Math.exp((-2 * Math.PI * 70) / sr);
    let px = 0;
    let y = 0;
    let peak = 0;
    for (let i = 0; i < len; i++) {
      y = k * (y + d[i] - px);
      px = d[i];
      d[i] = y;
      peak = Math.max(peak, Math.abs(y));
    }
    for (let i = 0; i < len; i++) d[i] *= 0.9 / peak;
    bufs.push(buf);
  }
  return bufs;
}

// ---- 真实录音的脚步声（类似 CS:GO / Valorant 那种战术靴踩水泥地）----
// 原始素材是 5 段很短（约 0.1 秒）的鞋底踩水泥地录音。每一步用两段拼起来：
// 鞋跟（音高压低一点，更沉）+ 40~85 毫秒后的鞋尖（轻一些），再加一点砂砾摩擦声，
// 经过低频加厚、中高频提亮、压缩，最后加一点水泥房间的短混响。预先渲染 10 种变化，播放时随机挑。
const STEP_FILES = [0, 1, 2, 3, 4].map((i) => `assets/audio/footstep_concrete_00${i}.ogg`);
let stepLoading = false;
let synthBufs = null;

function roomIR(oc, sr) {
  // 短混响：几个早期反射 + 指数衰减的噪声尾巴（约 0.3 秒）
  const len = Math.floor(sr * 0.32);
  const ir = oc.createBuffer(1, len, sr);
  const d = ir.getChannelData(0);
  for (const [t, a] of [[0.011, 0.5], [0.019, 0.35], [0.027, 0.3], [0.041, 0.2]]) d[Math.floor(t * sr)] += a;
  for (let i = 0; i < len; i++) d[i] += (Math.random() * 2 - 1) * 0.28 * Math.exp(-i / (sr * 0.07));
  return ir;
}

async function renderStep(clips, sr) {
  const len = Math.floor(sr * 0.42);
  const oc = new OfflineAudioContext(1, len, sr);
  const bus = oc.createGain();
  // 音色往“沉”调：200~300Hz 的“咚”加厚（笔记本、耳机也听得到），2~5kHz 的“嗒”压一点，高频收掉
  const hp = oc.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 45;
  const low = oc.createBiquadFilter(); low.type = 'lowshelf'; low.frequency.value = 110; low.gain.value = 4;
  const body = oc.createBiquadFilter(); body.type = 'peaking'; body.frequency.value = 240; body.Q.value = 1; body.gain.value = 6;
  const pres = oc.createBiquadFilter(); pres.type = 'peaking'; pres.frequency.value = 3200; pres.Q.value = 0.8; pres.gain.value = -1.5;
  const lp = oc.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 7000;
  const comp = oc.createDynamicsCompressor();
  comp.threshold.value = -20; comp.knee.value = 6; comp.ratio.value = 5; comp.attack.value = 0.001; comp.release.value = 0.09;
  bus.connect(hp).connect(low).connect(body).connect(pres).connect(lp).connect(comp);
  comp.connect(oc.destination);
  const conv = oc.createConvolver();
  conv.normalize = false;
  conv.buffer = roomIR(oc, sr);
  const wet = oc.createGain(); wet.gain.value = 0.22;
  comp.connect(conv).connect(wet).connect(oc.destination);

  const a = Math.floor(Math.random() * clips.length);
  const b = (a + 1 + Math.floor(Math.random() * (clips.length - 1))) % clips.length;
  const play = (buf, at, rate, gain) => {
    const s = oc.createBufferSource();
    s.buffer = buf;
    s.playbackRate.value = rate;
    const g = oc.createGain(); g.gain.value = gain;
    s.connect(g).connect(bus);
    s.start(at);
  };
  const t0 = 0.004;
  const toe = t0 + 0.04 + Math.random() * 0.045;
  play(clips[a], t0, 0.66 + Math.random() * 0.07, 1); // 鞋跟：音高压低，更沉
  play(clips[b], toe, 0.84 + Math.random() * 0.1, 0.3 + Math.random() * 0.15); // 鞋尖
  // 体重落地的“咚”：160Hz 往下滑到 70Hz 的短正弦，60 毫秒衰减完
  const th = oc.createOscillator();
  th.frequency.setValueAtTime(150 + Math.random() * 25, t0);
  th.frequency.exponentialRampToValueAtTime(70, t0 + 0.07);
  const tg = oc.createGain();
  tg.gain.setValueAtTime(0.0001, t0);
  tg.gain.exponentialRampToValueAtTime(0.55, t0 + 0.004);
  tg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.075);
  th.connect(tg).connect(bus);
  th.start(t0);
  th.stop(t0 + 0.09);
  // 砂砾摩擦：鞋尖落地时一小段带通噪声
  const n = oc.createBuffer(1, Math.floor(sr * 0.08), sr);
  const nd = n.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sr * 0.018)) * (Math.random() < 0.3 ? 1.6 : 0.6);
  const ns = oc.createBufferSource(); ns.buffer = n;
  const bp = oc.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2200 + Math.random() * 1200; bp.Q.value = 0.8;
  const ng = oc.createGain(); ng.gain.value = 0.035 + Math.random() * 0.025;
  ns.connect(bp).connect(ng).connect(bus);
  ns.start(toe - 0.005);

  const out = await oc.startRendering();
  const d = out.getChannelData(0);
  // 按平均响度归一化（每一步一样响），同时峰值不超过 0.95
  let peak = 0, e = 0;
  for (let i = 0; i < d.length; i++) { peak = Math.max(peak, Math.abs(d[i])); e += d[i] * d[i]; }
  const rms = Math.sqrt(e / d.length);
  if (peak > 0) {
    const k = Math.min(0.95 / peak, 0.14 / rms);
    for (let i = 0; i < d.length; i++) d[i] *= k;
  }
  return out;
}

async function loadSteps() {
  if (stepLoading || typeof OfflineAudioContext === 'undefined') return;
  stepLoading = true;
  try {
    const clips = await Promise.all(STEP_FILES.map(async (u) => ctx.decodeAudioData(await (await fetch(u)).arrayBuffer())));
    const bank = [];
    for (let v = 0; v < 10; v++) bank.push(await renderStep(clips, ctx.sampleRate));
    stepBufs = bank;
    lastStep = -1;
  } catch (e) {
    console.warn('脚步声素材加载失败，改用合成的脚步声', e);
  }
}

// vol: 0~1；pan: -1 左 ~ 1 右；muffle: 0~1，越远越闷
export function step(vol = 0.5, pan = 0, muffle = 0) {
  if (!ensure() || vol <= 0.01) return;
  // 录音还没加载好（或浏览器不支持 ogg）时先用合成的
  const bank = stepBufs || (synthBufs ||= makeSteps());
  let i = Math.floor(Math.random() * bank.length);
  if (i === lastStep) i = (i + 1) % bank.length;
  lastStep = i;

  const src = ctx.createBufferSource();
  src.buffer = bank[i];
  src.playbackRate.value = 0.93 + Math.random() * 0.14;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 14000 - Math.min(1, muffle) * 12000;
  const g = ctx.createGain();
  g.gain.value = vol * 1.4;
  src.connect(f).connect(g).connect(out(pan));
  src.start();
}

function beep(freq, start, dur, vol, type = 'square') {
  const t = ctx.currentTime + start;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  const g = ctx.createGain();
  env(g, t, vol, dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

export function hit(head) {
  if (!ensure()) return;
  beep(head ? 1500 : 950, 0, 0.06, 0.12);
}

export function kill() {
  if (!ensure()) return;
  beep(880, 0, 0.09, 0.15, 'triangle');
  beep(1320, 0.08, 0.14, 0.15, 'triangle');
}

export function hurt() {
  if (!ensure()) return;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 420;
  const g = ctx.createGain();
  env(g, t, 0.9, 0.18);
  src.connect(f).connect(g).connect(master);
  src.start(t);
  src.stop(t + 0.2);
}

export function reload() {
  if (!ensure()) return;
  beep(320, 0, 0.04, 0.08);
  beep(240, 0.5, 0.04, 0.08);
  beep(520, 1.35, 0.05, 0.1);
}

export function empty() {
  if (!ensure()) return;
  beep(200, 0, 0.03, 0.06);
}
