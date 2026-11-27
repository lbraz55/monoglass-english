// Question bank loading, session assembly and rank rules.

export const TOPICS = {
  family: 'Family Tree',
  present3: 'Simple Present · He/She/It',
  past: 'Simple Past',
  aux: 'Do / Does Questions',
  freq: 'Adverbs of Frequency',
  prep: 'In · On · At'
};

export const TYPE_LABEL = { mc: 'Multiple Choice', tf: 'True or False', jy: 'Justify Your Answer' };

export const SESSION_PLAN = [
  { type: 'mc', key: 'multipleChoice', count: 5 },
  { type: 'tf', key: 'trueFalse', count: 10 },
  { type: 'jy', key: 'justify', count: 10 }
];

export async function loadBank() {
  const res = await fetch('./data/questions.json');
  if (!res.ok) throw new Error(`Question bank failed to load (${res.status})`);
  return res.json();
}

export function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Pick n items, favouring the least-seen questions and spreading topics round-robin. */
function pickBalanced(pool, n, seen) {
  const byTopic = new Map();
  for (const q of pool) {
    if (!byTopic.has(q.topic)) byTopic.set(q.topic, []);
    byTopic.get(q.topic).push({ q, w: (seen[q.id] || 0) + Math.random() * 0.95 });
  }
  const queues = shuffle([...byTopic.values()]).map((list) => list.sort((a, b) => a.w - b.w));
  const out = [];
  while (out.length < n && queues.some((qq) => qq.length)) {
    for (const qq of queues) {
      if (out.length >= n) break;
      if (qq.length) out.push(qq.shift().q);
    }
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

/** 25 cards: 5 multiple choice → 10 true/false → 10 justify. */
export function buildDaily(bank, seen) {
  return SESSION_PLAN.flatMap(({ type, key, count }) =>
    pickBalanced(bank[key], count, seen).map((q) => prepare(q, type)));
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
