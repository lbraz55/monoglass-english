// Offline validation for "Justify Your Answer" cards.

export const PT_MESSAGE = 'English only! Explain the rule in English.';

// Common Portuguese words. Words that are also normal English (e.g. "no", "a", "singular") are left out on purpose.
const PT_WORDS = new Set([
  'porque', 'porquê', 'pq', 'não', 'nao', 'verbo', 'verbos', 'errado', 'errada', 'certo', 'certa',
  'frase', 'frases', 'correto', 'correta', 'incorreto', 'incorreta', 'sujeito', 'pessoa', 'terceira',
  'passado', 'presente', 'palavra', 'palavras', 'regra', 'regras', 'quando', 'pois', 'então', 'entao',
  'também', 'tambem', 'você', 'voce', 'ele', 'ela', 'eles', 'elas', 'isso', 'isto', 'esta', 'está',
  'estão', 'são', 'sao', 'tem', 'têm', 'mas', 'com', 'para', 'pra', 'uma', 'que', 'muito', 'sempre',
  'nunca', 'depois', 'antes', 'usamos', 'usa-se', 'deve', 'deveria', 'seria', 'fica', 'ficar', 'ser',
  'estar', 'é', 'da', 'das', 'dos', 'nas', 'nos', 'mesmo', 'mesma', 'outro', 'outra', 'aqui', 'certinho',
  'quê', 'tá', 'né', 'sim', 'explicação', 'gramática', 'gramatica', 'mãe', 'pai', 'irmão', 'irmã',
  'sobrinho', 'sobrinha', 'primo', 'prima', 'tio', 'tia', 'avó', 'avô', 'sogra', 'sogro'
]);

const tokens = (text) => (text.toLowerCase().match(/[\p{L}'’-]+/gu) || []);

export function wordCount(text) {
  return (String(text).match(/[\p{L}\p{N}'’-]+/gu) || []).length;
}

export function detectPortuguese(text, extra) {
  return findPortuguese(text, extra).length > 0;
}

/** Unique Portuguese words found (plus words containing ã / õ / ç). `extra` = optional Set of more words. */
export function findPortuguese(text, extra) {
  const found = new Set();
  for (const w of tokens(String(text))) {
    if (PT_WORDS.has(w) || (extra && extra.has(w)) || /[ãõç]/.test(w)) found.add(w);
  }
  return [...found];
}

// ---------- keyword matching ----------
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Short phrases (≤ 3 chars, e.g. "at", "has", "-es") must match a whole word.
 * Longer phrases match at the start of a word, so "irregular" also matches "irregularly".
 */
function phraseRegex(phrase) {
  const p = phrase.toLowerCase().trim();
  const body = esc(p).replace(/\s+/g, '[\\s-]+');
  // Quotes count as boundaries ('has'), contractions do not (hasn't ≠ has).
  const pre = '(^|[^a-z0-9])';
  return p.length <= 3
    ? new RegExp(`${pre}(${body})(?![a-z0-9]|['’][a-z])`, 'g')
    : new RegExp(`${pre}(${body}[a-z0-9'’-]*)`, 'g');
}

function findRanges(text, phrase) {
  const lower = text.toLowerCase();
  const re = phraseRegex(phrase);
  const ranges = [];
  let m;
  while ((m = re.exec(lower))) {
    const start = m.index + m[1].length;
    ranges.push([start, start + m[2].length]);
    if (re.lastIndex === m.index) re.lastIndex++;
  }
  return ranges;
}

const groupMatches = (text, group) => group.some((p) => findRanges(text, p).length > 0);

export function escapeHTML(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/**
 * Wrap phrases in <mark>. `sets` = [{ phrases: [...], cls: 'hit' | 'miss' }]; earlier sets win overlaps.
 */
export function highlight(text, sets) {
  const all = [];
  sets.forEach(({ phrases, cls }, pri) => phrases.forEach((p) => {
    findRanges(text, p).forEach(([a, b]) => all.push({ a, b, cls, pri }));
  }));
  all.sort((x, y) => x.a - y.a || x.pri - y.pri || (y.b - y.a) - (x.b - x.a));
  let html = '';
  let pos = 0;
  for (const r of all) {
    if (r.a < pos) continue;
    html += escapeHTML(text.slice(pos, r.a)) + `<mark class="${r.cls}">${escapeHTML(text.slice(r.a, r.b))}</mark>`;
    pos = r.b;
  }
  return html + escapeHTML(text.slice(pos));
}

/**
 * Validate and grade an explanation.
 * Returns { error } when the answer is rejected before grading, otherwise the grading result.
 */
export function checkJustify(text, verdict, q) {
  const clean = String(text).trim();
  if (detectPortuguese(clean)) return { error: PT_MESSAGE, kind: 'language' };
  if (verdict === null || verdict === undefined) return { error: 'Choose "Correct" or "Incorrect" first.', kind: 'verdict' };
  const n = wordCount(clean);
  const min = q.minWords || 5;
  if (n < min) return { error: `Too short — write at least ${min} words in English (${n}/${min}).`, kind: 'length' };

  const matched = q.keywords.map((g) => groupMatches(clean, g));
  const hits = matched.filter(Boolean).length;
  const need = Math.max(1, Math.ceil(q.keywords.length / 2));
  const verdictOk = verdict === q.correct;
  return {
    verdictOk,
    matched,
    hits,
    need,
    total: q.keywords.length,
    pass: verdictOk && hits >= need,
    userHTML: highlight(clean, [{ phrases: q.keywords.filter((_, i) => matched[i]).flat(), cls: 'hit' }]),
    modelHTML: highlight(q.model, [
      { phrases: q.keywords.filter((_, i) => matched[i]).flat(), cls: 'hit' },
      { phrases: q.keywords.filter((_, i) => !matched[i]).flat(), cls: 'miss' }
    ])
  };
}
