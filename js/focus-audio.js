// Focus soundscape — synthesized in real time with the Web Audio API. No audio files, no network.
//
//   brown noise ─ low-pass 280 Hz ─ gain ─┐
//   200 Hz sine ─ gain ─ LEFT  ─┐         │
//   214 Hz sine ─ gain ─ RIGHT ─┴ merger ─┤ (14 Hz beta binaural beat)
//   55 Hz sine + 110 Hz triangle ─ amp ◄─ 0.125 Hz LFO ─ pulse bus ─┤ (optional ambient pulse)
//                                                                   bed ─ duck ─ master (volume ≤ 0.60) ─ speakers
//
// Every gain change uses setTargetAtTime (smooth exponential approach) so nothing clicks or pops.
import { context, onSfx } from './audio.js';

export const MAX_VOLUME = 0.6;
export const DEFAULT_VOLUME = 0.35;

const SILENT = 0.0001;
const FADE_IN = 0.5;    // time constants in seconds (≈ 3× this to settle)
const FADE_OUT = 0.22;
const VOL_SLEW = 0.06;

export const clampVolume = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(MAX_VOLUME, Math.max(0, n)) : DEFAULT_VOLUME;
};

let settings = { muted: false, volume: DEFAULT_VOLUME, pulse: true };
let persist = () => {};
let active = false;      // a quiz session is on screen
let unlocked = false;    // the browser allowed audio (after a user gesture)
let playing = false;     // fading in or audible
let graph = null;
let graphCount = 0;      // how many times the graph was built (should stay 1 while a session runs)
let teardownTimer = 0;
const listeners = new Set();

// ---------------------------------------------------------------- public API
export function initFocusAudio(saved, onChange) {
  settings = {
    muted: !!saved?.muted,
    volume: clampVolume(saved?.volume ?? DEFAULT_VOLUME),
    pulse: saved?.pulse !== false
  };
  persist = onChange || persist;
  onSfx(duck);

  // Autoplay policy: audio may only start after a user gesture.
  const unlock = () => {
    const c = context();
    if (!c) return;
    c.resume().catch(() => {}).finally(() => {
      if (c.state !== 'running') return;
      unlocked = true;
      ['pointerdown', 'keydown', 'touchend'].forEach((t) => window.removeEventListener(t, unlock, true));
      reconcile();
    });
  };
  ['pointerdown', 'keydown', 'touchend'].forEach((t) => window.addEventListener(t, unlock, true));
  document.addEventListener('visibilitychange', reconcile);
}

/** The app calls this when a quiz session appears or disappears. */
export function setActive(on) {
  if (active === !!on) return;
  active = !!on;
  reconcile();
}

export function setMuted(m) {
  settings.muted = !!m;
  save();
  reconcile();
}
export const toggleMuted = () => setMuted(!settings.muted);

export function setVolume(v) {
  settings.volume = clampVolume(v);
  save();
  if (graph && playing) glide(graph.master.gain, Math.max(settings.volume, SILENT), VOL_SLEW);
  emit();
}

export function setPulse(on) {
  settings.pulse = !!on;
  save();
  if (graph) glide(graph.pulseBus.gain, settings.pulse ? 1 : SILENT, 0.4);
  emit();
}

export function getState() {
  const status = !active ? 'off'
    : settings.muted ? 'muted'
    : !unlocked ? 'waiting'
    : document.hidden ? 'paused'
    : 'playing';
  return { ...settings, status, max: MAX_VOLUME };
}

export function subscribe(fn) {
  listeners.add(fn);
  fn(getState());
  return () => listeners.delete(fn);
}

/** Live gain values, for diagnostics. */
export function debugLevels() {
  return graph
    ? { graphId: graph.id, builds: graphCount, master: graph.master.gain.value, duck: graph.duck.gain.value, playing }
    : { builds: graphCount, playing };
}

/** Briefly lower the soundscape so answer chimes stay crisp. */
export function duck() {
  if (!graph || !playing) return;
  const p = graph.duck.gain;
  const t = graph.ctx.currentTime;
  hold(p, t);
  p.setTargetAtTime(0.45, t, 0.03);   // gentle dip under the chime…
  p.setTargetAtTime(1, t + 0.3, 0.25); // …then back, without touching sources or the master envelope
}

// ---------------------------------------------------------------- internals
function save() { persist({ ...settings }); }
function emit() { const s = getState(); listeners.forEach((fn) => fn(s)); }

function hold(param, t) {
  if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(t);
  else { const v = param.value; param.cancelScheduledValues(t); param.setValueAtTime(v, t); }
}
function glide(param, target, tc) {
  const t = graph.ctx.currentTime;
  hold(param, t);
  param.setTargetAtTime(target, t, tc);
}

function reconcile() {
  const want = active && unlocked && !settings.muted && !document.hidden;
  if (want && !playing) fadeIn();
  else if (!want && playing) fadeOut();
  emit();
}

function fadeIn() {
  clearTimeout(teardownTimer);
  if (!graph) {
    const c = context();
    graph = c ? buildGraph(c, settings.pulse) : null;
    if (graph) graph.id = ++graphCount;
  }
  if (!graph) return;
  playing = true;
  glide(graph.master.gain, Math.max(settings.volume, SILENT), FADE_IN);
}

function fadeOut() {
  playing = false;
  if (!graph) return;
  glide(graph.master.gain, SILENT, FADE_OUT);
  clearTimeout(teardownTimer);
  teardownTimer = setTimeout(teardown, 1600); // free the CPU once silent
}

function teardown() {
  if (!graph || playing) return;
  graph.sources.forEach((s) => { try { s.stop(); } catch { /* already stopped */ } });
  graph.master.disconnect();
  graph = null;
}

/** Stereo brown noise with a crossfaded loop point, so the loop never clicks. */
function brownNoiseBuffer(c, seconds = 8) {
  const len = Math.floor(c.sampleRate * seconds);
  const fade = Math.floor(c.sampleRate * 0.5);
  const buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const raw = new Float32Array(len + fade);
    let last = 0;
    for (let i = 0; i < raw.length; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; // leaky integrator = brown (1/f²) noise
      raw[i] = last * 3.5;
    }
    const out = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) out[i] = raw[i];
    for (let i = 0; i < fade; i++) { // blend the start with the natural continuation of the end
      const k = i / fade;
      out[i] = raw[i] * k + raw[len + i] * (1 - k);
    }
  }
  return buf;
}

/** Builds the soundscape on any (Offline)AudioContext. Exported so it can be rendered and measured in tests. */
export function buildGraph(c, pulseOn = true, destination = c.destination) {
  const t = c.currentTime;
  const sources = [];

  const master = c.createGain();
  master.gain.setValueAtTime(SILENT, t);
  const duckGain = c.createGain();
  const bed = c.createGain();
  bed.connect(duckGain); duckGain.connect(master); master.connect(destination);

  // 1 · brown noise, low-passed at 280 Hz
  const noise = c.createBufferSource();
  noise.buffer = brownNoiseBuffer(c);
  noise.loop = true;
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass'; lp.frequency.value = 280; lp.Q.value = 0.5;
  const noiseGain = c.createGain();
  noiseGain.gain.value = 0.55;
  noise.connect(lp); lp.connect(noiseGain); noiseGain.connect(bed);
  sources.push(noise);

  // 2 · binaural beat: 200 Hz left, 214 Hz right → 14 Hz (beta) difference
  const merger = c.createChannelMerger(2);
  [[200, 0], [214, 1]].forEach(([f, ch]) => {
    const o = c.createOscillator();
    o.type = 'sine'; o.frequency.value = f;
    const g = c.createGain(); g.gain.value = 0.035;
    o.connect(g); g.connect(merger, 0, ch);
    sources.push(o);
  });
  merger.connect(bed);

  // 3 · optional ambient sub-bass pulse, breathing every 8 s
  const pulseAmp = c.createGain();
  pulseAmp.gain.value = 0.045;
  const sub = c.createOscillator(); sub.type = 'sine'; sub.frequency.value = 55;
  const tri = c.createOscillator(); tri.type = 'triangle'; tri.frequency.value = 110;
  const triGain = c.createGain(); triGain.gain.value = 0.35;
  const lfo = c.createOscillator(); lfo.frequency.value = 0.125;
  const lfoDepth = c.createGain(); lfoDepth.gain.value = 0.04;
  sub.connect(pulseAmp); tri.connect(triGain); triGain.connect(pulseAmp);
  lfo.connect(lfoDepth); lfoDepth.connect(pulseAmp.gain);
  const pulseBus = c.createGain();
  pulseBus.gain.setValueAtTime(pulseOn ? 1 : SILENT, t);
  pulseAmp.connect(pulseBus); pulseBus.connect(bed);
  sources.push(sub, tri, lfo);

  sources.forEach((s) => s.start(t));
  return { ctx: c, master, duck: duckGain, pulseBus, sources };
}
