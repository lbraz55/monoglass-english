// Local persistence — everything lives in localStorage. No accounts, no network.
const KEY = 'monoglass.v1';

const defaults = () => ({
  name: '',
  sound: true,
  seen: {},            // questionId -> times answered
  lastSeen: {},        // questionId -> session number when last answered
  missed: {},          // questionId -> { count, at } while a mistake is still open (cleared by a correct answer)
  sessionNo: 0,        // daily sessions started
  ranks: [],           // unlocked rank ids
  stats: { sessions: 0, answered: 0, correct: 0, bestStreak: 0, bestScore: 0, bestAcc: 0 },
  daily: { date: '', sessions: 0, bestAcc: 0, drillDone: false, perfect: false },
  dayStreak: 0,
  lastStudyDay: '',
  essay: { xp: 0, count: 0, streak: 0, lastDay: '' },
  focus: { muted: false, volume: 0.35, pulse: true } // background focus audio (volume capped at 0.60)
});

export function dayKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export const todayKey = () => dayKey();
export const yesterdayKey = () => { const d = new Date(); d.setDate(d.getDate() - 1); return dayKey(d); };

export const store = {
  load() {
    const base = defaults();
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!raw || typeof raw !== 'object') return base;
      return {
        ...base, ...raw,
        stats: { ...base.stats, ...(raw.stats || {}) },
        daily: { ...base.daily, ...(raw.daily || {}) },
        essay: { ...base.essay, ...(raw.essay || {}) },
        focus: { ...base.focus, ...(raw.focus || {}) },
        seen: { ...(raw.seen || {}) },
        lastSeen: { ...(raw.lastSeen || {}) },
        missed: { ...(raw.missed || {}) },
        ranks: Array.isArray(raw.ranks) ? raw.ranks : []
      };
    } catch { return base; }
  },
  save(state) {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage full or blocked */ }
  },
  reset() {
    try { [KEY, ESSAYS_KEY, DRAFT_KEY].forEach((k) => localStorage.removeItem(k)); } catch { /* ignore */ }
  }
};

// ---------------------------------------------------------------- essays
const ESSAYS_KEY = 'monoglass.essays.v1';
const DRAFT_KEY = 'monoglass.essayDraft.v1';
const MAX_ESSAYS = 100;

export const essayStore = {
  list() {
    try {
      const a = JSON.parse(localStorage.getItem(ESSAYS_KEY) || '[]');
      return Array.isArray(a) ? a : [];
    } catch { return []; }
  },
  get(id) { return this.list().find((e) => e.id === id) || null; },
  /** Returns true when saved. */
  add(entry) {
    const all = [entry, ...this.list()].slice(0, MAX_ESSAYS);
    try { localStorage.setItem(ESSAYS_KEY, JSON.stringify(all)); return true; } catch { return false; }
  },
  remove(id) {
    try { localStorage.setItem(ESSAYS_KEY, JSON.stringify(this.list().filter((e) => e.id !== id))); } catch { /* ignore */ }
  },
  getDraft() {
    try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null')?.text || ''; } catch { return ''; }
  },
  setDraft(text) {
    try {
      if (text) localStorage.setItem(DRAFT_KEY, JSON.stringify({ text, updated: Date.now() }));
      else localStorage.removeItem(DRAFT_KEY);
    } catch { /* ignore */ }
  }
};
