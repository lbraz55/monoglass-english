// Question bank loading, session assembly and rank rules.

export const TOPICS = {
  family: 'Family Tree',
  present3: 'Simple Present · He/She/It',
  past: 'Simple Past',
  aux: 'Do / Does Questions',
  freq: 'Adverbs of Frequency',
  prep: 'In · On · At',
  reading: 'Reading Practice'
};

export const TYPE_LABEL = { mc: 'Multiple Choice', tf: 'True or False', jy: 'Justify Your Answer' };

// `reading` = how many of the count must be reading-passage questions (guaranteed reading practice).
export const SESSION_PLAN = [
  { type: 'mc', key: 'multipleChoice', count: 5, reading: 1 },
  { type: 'tf', key: 'trueFalse', count: 10, reading: 2 },
  { type: 'jy', key: 'justify', count: 10, reading: 1 }
];

export async function loadBank() {
  const res = await fetch('./data/questions.json');
  if (!res.ok) throw new Error(`Question bank failed to load (${res.status})`);
  return normalizeBank(await res.json());
}

/**
 * Accepts both naming styles, so new questions can be written either way:
 *   multipleChoice | multiple_choice, trueFalse | true_or_false, justify
 *   sentence | prompt_en, model | model_explanation_en, minWords | min_words
 */
export function normalizeBank(raw) {
  const list = (a, b) => [...(raw[a] || []), ...(raw[b] || [])];
  return {
    passages: Object.fromEntries((raw.passages || []).map((p) => [p.id, p])),
    multipleChoice: list('multipleChoice', 'multiple_choice'),
    trueFalse: list('trueFalse', 'true_or_false'),
    justify: (raw.justify || []).map((q) => ({
      ...q,
      sentence: q.sentence ?? q.prompt_en,
      model: q.model ?? q.model_explanation_en,
      minWords: q.minWords ?? q.min_words ?? 5
    }))
  };
}

export function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Priority (higher = picked first):
 *   never seen → 3 · seen k sessions ago → min(k − 1, 3) · still-open mistake → +3.5 (beats the recency ceiling) · plus a little randomness.
 */
export function priority(q, h) {
  const last = h.lastSeen[q.id];
  const recency = last === undefined ? (h.seen[q.id] ? 1 : 3) : Math.min(Math.max(h.sessionNo - last - 1, 0), 3);
  return recency + (h.missed[q.id] ? 3.5 : 0) + Math.random() * 0.9;
}

/**
 * Pick n items by priority across the whole pool, with a per-topic cap so a session
 * still mixes topics (cap = ceil(n / topics) + 1, relaxed only if the pool runs short).
 */
function pickBalanced(pool, n, h) {
  const ranked = pool.map((q) => ({ q, w: priority(q, h) })).sort((a, b) => b.w - a.w);
  const topics = new Set(pool.map((q) => q.topic)).size || 1;
  const cap = Math.ceil(n / topics) + 1;
  const count = {};
  const out = [];
  for (const { q } of ranked) {
    if (out.length >= n) break;
    if ((count[q.topic] || 0) >= cap) continue;
    count[q.topic] = (count[q.topic] || 0) + 1;
    out.push(q);
  }
  for (const { q } of ranked) { // top up if caps left gaps
    if (out.length >= n) break;
    if (!out.includes(q)) out.push(q);
  }
  return shuffle(out);
}

/** Make a playable copy of a bank question (multiple-choice options get shuffled). */
export function prepare(src, type) {
  const q = { ...src, type, src };
  if (type === 'mc') {
    const order = shuffle(src.options.map((_, i) => i));
    q.options = order.map((i) => src.options[i]);
    q.answer = order.indexOf(src.answer);
  }
  return q;
}

/**
 * Always exactly 25 cards: 5 multiple choice → 10 true/false → 10 justify, sampled from the whole bank.
 * Each format reserves a few reading-passage questions; reading cards come first within their format
 * so the passage is read before the grammar-only cards.
 */
export function buildDaily(bank, history) {
  const h = { seen: {}, lastSeen: {}, missed: {}, sessionNo: 0, ...history };
  return SESSION_PLAN.flatMap(({ type, key, count, reading }) => {
    const pool = bank[key];
    const readingPool = pool.filter((q) => q.passageId);
    const r = Math.min(reading || 0, readingPool.length);
    const picked = [
      ...pickBalanced(readingPool, r, h),
      ...pickBalanced(pool.filter((q) => !q.passageId), count - r, h)
    ];
    return picked.map((q) => prepare(q, type));
  });
}

export function buildDrill(mistakes) {
  const order = { mc: 0, tf: 1, jy: 2 };
  return mistakes
    .map((q) => prepare(q.src, q.type))
    .sort((a, b) => order[a.type] - order[b.type]);
}

export const RANKS = [
  { id: 'graphite', title: 'Graphite Learner', acc: 0, streak: 0 },
  { id: 'charcoal', title: 'Charcoal Reader', acc: 40, streak: 2 },
  { id: 'ash', title: 'Ash Apprentice', acc: 55, streak: 3 },
  { id: 'smoke', title: 'Smoke Scholar', acc: 65, streak: 5 },
  { id: 'silver', title: 'Silver Speaker', acc: 75, streak: 7 },
  { id: 'chrome', title: 'Chrome Grammarian', acc: 85, streak: 10 },
  { id: 'pearl', title: 'Pearl Linguist', acc: 92, streak: 15 },
  { id: 'obsidian', title: 'Obsidian Master', acc: 100, streak: 25 }
];

export const qualifies = (rank, acc, bestStreak) => acc >= rank.acc && bestStreak >= rank.streak;

export function rankRequirement(r) {
  if (!r.acc && !r.streak) return 'Finish any 25-card session';
  return `${r.acc}%+ accuracy · ${r.streak}x best combo`;
}
