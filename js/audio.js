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

// 脚步声：鞋底擦地的中高频噪声 + 中频“咚”，每步音高略有随机。
// 频率放在 150Hz 以上，笔记本扬声器和耳机都能放出来。
export function step(vol = 0.5, pan = 0) {
  if (!ensure() || vol <= 0.01) return;
  const t = ctx.currentTime;
  const dest = out(pan);

  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.playbackRate.value = 0.85 + Math.random() * 0.3;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = 900 + Math.random() * 500;
  f.Q.value = 0.7;
  const g = ctx.createGain();
  env(g, t, 2.6 * vol, 0.09);
  src.connect(f).connect(g).connect(dest);
  src.start(t, Math.random() * 0.2);
  src.stop(t + 0.11);

  const o = ctx.createOscillator();
  o.type = 'triangle';
  o.frequency.setValueAtTime(210 + Math.random() * 40, t);
  o.frequency.exponentialRampToValueAtTime(120, t + 0.06);
  const g2 = ctx.createGain();
  env(g2, t, 0.9 * vol, 0.07);
  o.connect(g2).connect(dest);
  o.start(t);
  o.stop(t + 0.09);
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
