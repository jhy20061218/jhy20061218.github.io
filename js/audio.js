// 用 WebAudio 合成音效，不需要音频文件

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
    const len = Math.floor(ctx.sampleRate * 0.4);
    noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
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

export function shot(vol = 1, pan = 0) {
  if (!ensure() || vol <= 0.01) return;
  const t = ctx.currentTime;
  const dest = out(pan);

  const src = ctx.createBufferSource();
  src.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.setValueAtTime(5200 * Math.max(0.35, vol), t);
  f.frequency.exponentialRampToValueAtTime(600, t + 0.14);
  const g = ctx.createGain();
  env(g, t, 0.9 * vol, 0.16);
  src.connect(f).connect(g).connect(dest);
  src.start(t);
  src.stop(t + 0.2);

  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(150, t);
  o.frequency.exponentialRampToValueAtTime(45, t + 0.09);
  const g2 = ctx.createGain();
  env(g2, t, 0.8 * vol, 0.1);
  o.connect(g2).connect(dest);
  o.start(t);
  o.stop(t + 0.12);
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

// vol: 0~1；pan: -1 左 ~ 1 右；muffle: 0~1，越远越闷
export function step(vol = 0.5, pan = 0, muffle = 0) {
  if (!ensure() || vol <= 0.01) return;
  if (!stepBufs) stepBufs = makeSteps();
  let i = Math.floor(Math.random() * stepBufs.length);
  if (i === lastStep) i = (i + 1) % stepBufs.length;
  lastStep = i;

  const src = ctx.createBufferSource();
  src.buffer = stepBufs[i];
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
