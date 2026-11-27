// Focus Audio control: HUD pill + glass panel (mute, volume capped at 60%, ambient pulse toggle).
import * as focus from './focus-audio.js';

const STATUS_TEXT = {
  playing: 'Playing',
  muted: 'Muted',
  waiting: 'Tap anywhere to start',
  paused: 'Paused',
  off: 'Off'
};

export function bindFocusUI() {
  const btn = document.getElementById('focusBtn');
  const panel = document.getElementById('focusPanel');
  const mute = document.getElementById('fpMute');
  const vol = document.getElementById('fpVol');
  const out = document.getElementById('fpVolOut');
  const pulse = document.getElementById('fpPulse');
  const stateEl = document.getElementById('fpState');
  vol.max = String(Math.round(focus.MAX_VOLUME * 100)); // the slider physically cannot exceed the cap

  const open = (on) => {
    panel.hidden = !on;
    btn.setAttribute('aria-expanded', String(on));
    document.body.classList.toggle('fp-open', on);
  };

  btn.addEventListener('click', (e) => { e.stopPropagation(); open(panel.hidden); });
  document.addEventListener('pointerdown', (e) => {
    if (!panel.hidden && !panel.contains(e.target) && !btn.contains(e.target)) open(false);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) { open(false); btn.focus(); } });
  // keep key presses inside the panel away from the quiz shortcuts (A–D, T/F, Enter…)
  panel.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); });

  mute.addEventListener('click', () => focus.toggleMuted());
  vol.addEventListener('input', () => focus.setVolume(Number(vol.value) / 100));
  pulse.addEventListener('change', () => focus.setPulse(pulse.checked));

  focus.subscribe((s) => {
    const pct = Math.round(s.volume * 100);
    if (document.activeElement !== vol) vol.value = String(pct);
    vol.style.setProperty('--v', String(pct / Math.round(s.max * 100)));
    out.textContent = `${pct}%`;
    pulse.checked = s.pulse;
    mute.textContent = s.muted ? 'Unmute' : 'Mute';
    mute.setAttribute('aria-pressed', String(s.muted));
    stateEl.textContent = STATUS_TEXT[s.status];
    btn.dataset.status = s.status;
    btn.setAttribute('aria-label', `Focus Audio: ${STATUS_TEXT[s.status]}`);
    if (s.status === 'off') open(false);
  });
}
