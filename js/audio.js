// Synthesized sound effects (Web Audio API). No audio files.
let ctx = null;
let out = null;
let noiseBuf = null;
let enabled = true;

let sfxListener = null;

export function setEnabled(v) { enabled = !!v; }

/**
 * Called when an answer-feedback sound plays (chime, thud, milestone, fanfare) so the focus soundscape
 * can duck. UI clicks and ticks do NOT duck — otherwise every card change would dip the background.
 */
export function onSfx(fn) { sfxListener = fn; }
const feedback = () => { if (enabled && sfxListener) sfxListener(); };

/** The shared AudioContext (created on demand). Sound effects and the focus soundscape both use it. */
export function context() {
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ctx = new C();
    const comp = ctx.createDynamicsCompressor();
    const master = ctx.createGain();
    master.gain.value = 0.7;
    comp.connect(master);
    master.connect(ctx.destination);
    out = comp;
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

function ac() {
  if (!enabled) return null;
  return context();
}

function noiseBuffer(c) {
  if (noiseBuf) return noiseBuf;
  const len = Math.floor(c.sampleRate * 0.5);
  noiseBuf = c.createBuffer(1, len, c.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return noiseBuf;
}

function tone(c, { freq, to = null, type = 'sine', t = 0, dur = 0.3, gain = 0.2, attack = 0.005 }) {
  const s = c.currentTime + t;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, s);
  if (to) o.frequency.exponentialRampToValueAtTime(to, s + dur);
  g.gain.setValueAtTime(0.0001, s);
  g.gain.exponentialRampToValueAtTime(gain, s + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, s + dur);
  o.connect(g); g.connect(out);
  o.start(s); o.stop(s + dur + 0.05);
}

function noise(c, { t = 0, dur = 0.03, gain = 0.3, type = 'bandpass', freq = 3000, q = 1 }) {
  const s = c.currentTime + t;
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c);
  const f = c.createBiquadFilter();
  f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, s);
  g.gain.exponentialRampToValueAtTime(gain, s + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, s + dur);
  src.connect(f); f.connect(g); g.connect(out);
  src.start(s); src.stop(s + dur + 0.02);
}

/** Mechanical key click. */
export function click() {
  const c = ac(); if (!c) return;
  noise(c, { dur: 0.02, gain: 0.45, freq: 4200, q: 2.5 });
  tone(c, { freq: 2600, type: 'square', dur: 0.012, gain: 0.03 });
  tone(c, { freq: 190, dur: 0.045, gain: 0.12 });
}

/** Tiny tick — the card is ready to be answered. */
export function tick() {
  const c = ac(); if (!c) return;
  noise(c, { dur: 0.012, gain: 0.18, freq: 6500, q: 4 });
  tone(c, { freq: 1760, dur: 0.05, gain: 0.03 });
}

/** Ascending chime; pitch climbs with the combo level. */
export function chime(level = 1) {
  const c = ac(); if (!c) return;
  feedback();
  const semis = Math.min(Math.max(level - 1, 0), 12);
  const base = 523.25 * Math.pow(2, semis / 12);
  [0, 4, 7, 12].forEach((n, i) => {
    const f = base * Math.pow(2, n / 12);
    tone(c, { freq: f, t: i * 0.06, dur: 0.55, gain: 0.14 });
    tone(c, { freq: f * 2, t: i * 0.06, dur: 0.28, gain: 0.035, type: 'triangle' });
  });
}

/** Low thud for mistakes. */
export function thud() {
  const c = ac(); if (!c) return;
  feedback();
  tone(c, { freq: 140, to: 40, dur: 0.38, gain: 0.6 });
  tone(c, { freq: 72, type: 'triangle', dur: 0.26, gain: 0.18 });
  noise(c, { type: 'lowpass', freq: 240, q: 0.7, dur: 0.14, gain: 0.45 });
}

/** Rejection buzz (e.g. non-English answer). */
export function buzz() {
  const c = ac(); if (!c) return;
  tone(c, { freq: 155, type: 'sawtooth', dur: 0.08, gain: 0.06 });
  tone(c, { freq: 140, type: 'sawtooth', t: 0.11, dur: 0.1, gain: 0.06 });
}

/** Combo milestone shimmer. */
export function milestone() {
  const c = ac(); if (!c) return;
  feedback();
  [0, 7, 12, 19, 24].forEach((n, i) => {
    tone(c, { freq: 659.25 * Math.pow(2, n / 12), t: i * 0.045, dur: 0.4, gain: 0.07, type: 'triangle' });
  });
  noise(c, { type: 'highpass', freq: 7000, q: 0.5, dur: 0.5, gain: 0.05, t: 0.05 });
}

/** Rank unlocked fanfare. */
export function unlock() {
  const c = ac(); if (!c) return;
  feedback();
  [0, 4, 7, 11, 12, 16, 19, 24].forEach((n, i) => {
    const f = 392 * Math.pow(2, n / 12);
    tone(c, { freq: f, t: i * 0.075, dur: 0.7, gain: 0.1 });
    tone(c, { freq: f * 2, t: i * 0.075, dur: 0.35, gain: 0.025, type: 'triangle' });
  });
}

/** Soft two-note "reveal" for "I don't know": no penalty sound, just a gentle cue. */
export function reveal() {
  const c = ac(); if (!c) return;
  feedback();
  tone(c, { freq: 659.25, dur: 0.35, gain: 0.07, type: 'triangle' });
  tone(c, { freq: 493.88, t: 0.12, dur: 0.5, gain: 0.07, type: 'triangle' });
}
