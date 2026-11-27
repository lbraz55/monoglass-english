// Offline validation for "Justify Your Answer" cards.
import { tokenize, phraseStems, findPhrase } from './text-norm.js';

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

// ---------- concept matching ----------

/**
 * Synonym clusters. Any keyword in a question's concept group pulls in its cluster, so learners can phrase
 * the rule naturally ("3rd person", "no s", "comes first"…). Keys and values go through the same
 * normalization as the answer (contractions, plurals, typos), so variants need not be listed.
 */
const SYNONYMS = {
  'third person': ['3rd person', 'he she it', 'he', 'she', 'it', 'singular subject', 'singular', 'one person'],
  singular: ['third person', '3rd person', 'one person', 'he', 'she', 'it'],
  he: ['third person', '3rd person', 'singular'],
  she: ['third person', '3rd person', 'singular'],
  base: ['base form', 'infinitive', 'bare infinitive', 'base verb', 'simple form', 'root form', 'dictionary form',
    'plain form', 'no s', 'without s', 'not add s', 'does not take s', 'lose the s', 'drop the s', 'remove the s'],
  infinitive: ['base', 'base form', 'base verb', 'simple form', 'root form', 'no s', 'without s'],
  bare: ['base', 'base form', 'infinitive'],
  'no s': ['without s', 'no -s', 'drop the s', 'remove the s', 'lose the s', 'not add s', 'base form', 'infinitive'],
  irregular: ['irregular verb', 'not regular', 'special past form', 'special form', 'does not use ed', 'no ed', 'not ed'],
  regular: ['ed', 'add ed', 'regular verb'],
  past: ['simple past', 'past tense', 'past form', 'yesterday', 'ago', 'last', 'already happened', 'finished action'],
  ed: ['add ed', 'regular', 'regular verb', 'past form'],
  'no -s': ['no s', 'without s', 'never add s', 'not add s', 'same for every subject', 'does not change', 'same form'],
  same: ['same form', 'does not change', 'no change', 'never change', 'every subject', 'all subjects', 'all persons'],
  never: ['never add', 'not add', 'no s'],
  before: ['in front of', 'comes first', 'goes first', 'precede', 'placed before', 'ahead of', 'come before', 'goes before'],
  after: ['follow', 'comes after', 'goes after', 'placed after', 'behind', 'come after'],
  'to be': ['verb be', 'be verb', 'verb to be', 'am', 'is', 'are', 'was', 'were', 'be'],
  'main verb': ['action verb', 'verb', 'lexical verb', 'ordinary verb', 'normal verb'],
  verb: ['main verb', 'action verb'],
  plural: ['more than one', 'they', 'we', 'many'],
  they: ['plural', 'more than one'],
  "don't": ['do not', 'do'],
  "doesn't": ['does not'],
  does: ['does not', 'doesn\'t'],
  did: ['did not', 'past auxiliary'],
  time: ['clock', 'hour', "o'clock", 'time of day', 'exact time', 'pm', 'a m', 'p m'],
  clock: ['time', 'hour', "o'clock"],
  day: ['date', 'weekday', 'days of the week', 'specific day', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
  date: ['day', 'specific day', 'specific date'],
  specific: ['exact', 'particular', 'precise'],
  season: ['summer', 'winter', 'spring', 'autumn', 'fall'],
  month: ['months', 'january', 'july', 'march'],
  long: ['longer', 'long period', 'big period', 'period of time'],
  period: ['long period', 'period of time', 'longer time'],
  point: ['spot', 'position', 'specific place', 'exact place'],
  place: ['location', 'spot', 'position'],
  location: ['place', 'spot', 'position'],
  enclosed: ['inside', 'within', 'closed space', 'inside a space'],
  consonant: ['consonant letter', 'not a vowel'],
  vowel: ['vowel letter', 'a e i o u'],
  change: ['becomes', 'turns into', 'replace', 'changes to'],
  ies: ['y to i', 'y becomes i', 'change y', 'change the y'],
  'y to i': ['ies', 'y becomes i', 'change the y'],
  es: ['add es'],
  'in-law': ['in law', 'by marriage', 'marriage', 'married', 'spouse'],
  married: ['marriage', 'spouse', 'husband', 'wife', 'in law'],
  marriage: ['married', 'spouse', 'in law'],
  husband: ['spouse', 'partner', 'married'],
  spouse: ['husband', 'wife', 'partner', 'married'],
  grandfather: ['grandpa', 'granddad', 'grandparent'],
  grandparent: ['grandfather', 'grandmother', 'grandpa', 'grandma'],
  parent: ['mother', 'father', 'mom', 'dad', 'parents'],
  child: ['children', 'kid', 'son', 'daughter'],
  son: ['boy', 'male', 'child'],
  daughter: ['girl', 'female', 'child'],
  male: ['boy', 'man', 'son'],
  female: ['girl', 'woman', 'daughter'],
  brother: ['sibling', 'uncle'],
  uncle: ['parent\'s brother', 'father\'s brother', 'mother\'s brother'],
  aunt: ['parent\'s sister', 'mother\'s sister', 'father\'s sister']
};

/**
 * Topic clusters: content words that show the explanation is about the right grammar area even when it
 * doesn't use the question's exact concepts. Very common words (he, it, is, in, on…) are left out on purpose.
 */
const TOPIC_TERMS = {
  present3: ['third person', 'singular', 'add s', 'es', 'ies', 'has', 'ending', 'present', 'subject', 'present simple', 'simple present'],
  past: ['past', 'ed', 'ied', 'irregular', 'regular', 'did', 'yesterday', 'ago', 'tense', 'last'],
  aux: ['does', 'base', 'infinitive', 'question', 'negative', 'auxiliary', 'helping verb', 'do not', 'does not', 'plural', 'singular'],
  freq: ['adverb', 'frequency', 'before', 'after', 'to be', 'position', 'placement', 'always', 'usually', 'often', 'rarely', 'never', 'sometimes', 'main verb'],
  prep: ['preposition', 'time', 'day', 'date', 'hour', 'clock', 'place', 'month', 'year', 'season', 'surface', 'location', 'specific'],
  family: ['relative', 'family', 'parent', 'sibling', 'marriage', 'married', 'in law', 'child', 'generation', 'male', 'female',
    'grandparent', 'aunt', 'uncle', 'cousin', 'niece', 'nephew', 'brother', 'sister', 'son', 'daughter']
};

const MIN_WORDS_DEFAULT = 4;

/** Expand a concept group with its synonym clusters → list of phrases. */
function expandGroup(group) {
  const out = new Set(group);
  for (const p of group) (SYNONYMS[p.toLowerCase()] || []).forEach((x) => out.add(x));
  return [...out];
}

/** Match phrases against tokens; returns ranges of every hit. */
function matchPhrases(tokens, phrases) {
  const ranges = [];
  for (const p of phrases) findPhrase(tokens, phraseStems(p)).forEach((r) => ranges.push(r));
  return ranges;
}

export function escapeHTML(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Wrap ranges in <mark>. `sets` = [{ ranges: [[a,b]…], cls }]; earlier sets win overlaps. */
function markRanges(text, sets) {
  const all = [];
  sets.forEach(({ ranges, cls }, pri) => ranges.forEach(([a, b]) => all.push({ a, b, cls, pri })));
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
 * Drop verdict phrases such as "it is wrong", "this sentence is not correct", "I think it's right":
 * they say nothing about the rule, and their "it"/"is" would otherwise count as grammar concepts.
 */
const SUBJ = new Set(['it', 'this', 'that', 'sentence', 'answer', 'phrase', 'one']);
const BE = new Set(['is', 'was', 'are', 'seems', 'look', 'sound']);
const JUDGE = new Set(['correct', 'incorrect', 'wrong', 'right', 'ok', 'okay', 'fine', 'good', 'bad', 'true', 'false', 'grammatical', 'ungrammatical', 'perfect']);
function withoutVerdictPhrases(tokens) {
  const drop = new Set();
  for (let i = 0; i < tokens.length; i++) {
    if (!SUBJ.has(tokens[i].w)) continue;
    let j = i + 1;
    if (tokens[j]?.w === 'sentence') j++;               // "this sentence is …"
    if (!BE.has(tokens[j]?.s) && !BE.has(tokens[j]?.w)) continue;
    let k = j + 1;
    if (tokens[k]?.w === 'not') k++;
    if (['grammatically', 'completely', 'totally', 'very', 'all'].includes(tokens[k]?.w)) k++;
    if (JUDGE.has(tokens[k]?.w)) for (let x = i; x <= k; x++) drop.add(x);
  }
  return tokens.filter((_, i) => !drop.has(i));
}

/** Plain-language label for a concept group (its first, shortest-looking phrase). */
const conceptLabel = (group) => group[0].replace(/^-/, '-');

/**
 * Validate and grade an explanation.
 *
 * Accepted when: written in English, Correct/Incorrect verdict is right, at least `minWords` words, and
 *   • at least ONE of the question's core concepts is recognized (with synonyms, contractions, plurals, typos), or
 *   • at least TWO distinct terms from the question's grammar area show a clear explanation of the rule.
 *
 * Returns { error } when rejected before grading, otherwise the grading result.
 */
export function checkJustify(text, verdict, q) {
  const clean = String(text).trim();
  if (detectPortuguese(clean)) return { error: PT_MESSAGE, kind: 'language' };
  if (verdict === null || verdict === undefined) return { error: 'Choose "Correct" or "Incorrect" first.', kind: 'verdict' };
  const n = wordCount(clean);
  const min = q.minWords || MIN_WORDS_DEFAULT;
  if (n < min) return { error: `Almost there — write at least ${min} words in English (${n}/${min}).`, kind: 'length' };

  const tokens = withoutVerdictPhrases(tokenize(clean));
  const groups = q.keywords.map(expandGroup);
  const groupRanges = groups.map((g) => matchPhrases(tokens, g));
  const matched = groupRanges.map((r) => r.length > 0);
  const hits = matched.filter(Boolean).length;

  // grammar-area relevance (fallback for clear explanations in other words)
  const area = TOPIC_TERMS[q.grammar || q.topic] || [];
  const topicHits = new Set();
  const topicRanges = [];
  for (const term of area) {
    const r = findPhrase(tokens, phraseStems(term));
    if (r.length) { topicHits.add(term); topicRanges.push(...r); }
  }

  const verdictOk = verdict === q.correct;
  const conceptOk = hits >= 1 || topicHits.size >= 2;
  const pass = verdictOk && conceptOk;
  const missed = q.keywords.filter((_, i) => !matched[i]).map(conceptLabel);

  let tip = '';
  if (!verdictOk) tip = `Look again: the sentence is ${q.correct ? 'correct' : 'incorrect'}. Compare your idea with the model explanation.`;
  else if (!conceptOk) tip = `Name the grammar rule. Key idea: “${conceptLabel(q.keywords[0])}”.`;
  else if (missed.length) tip = `Good explanation! To make it even stronger, you could also mention: ${missed.map((m) => `“${m}”`).join(', ')}.`;

  // model explanation: mark concepts the learner used vs. ones they could add
  const modelTokens = tokenize(q.model);
  const modelHit = [];
  const modelMiss = [];
  groups.forEach((g, i) => (matched[i] ? modelHit : modelMiss).push(...matchPhrases(modelTokens, q.keywords[i])));

  return {
    verdictOk,
    matched,
    hits,
    topicHits: [...topicHits],
    need: 1,
    total: q.keywords.length,
    pass,
    level: !pass ? 'retry' : hits === q.keywords.length ? 'full' : 'accepted',
    tip,
    userHTML: markRanges(clean, [{ ranges: groupRanges.flat(), cls: 'hit' }, { ranges: topicRanges, cls: 'rel' }]),
    modelHTML: markRanges(q.model, [{ ranges: modelHit, cls: 'hit' }, { ranges: modelMiss, cls: 'miss' }])
  };
}
