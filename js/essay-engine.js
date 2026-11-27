// Offline essay engine: line wrapping, validation and the self-review evaluator. Pure functions, no DOM.
import { findPortuguese, wordCount } from './validator.js';

export const CPL = 48;            // characters per line on the "paper sheet"
export const MIN_LINES = 15;
export const MAX_LINES = 30;
export const MIN_AVG_WORDS = 4;   // per written line — stops one-word-per-line padding
export const ESSAY_PT_MESSAGE = 'English only! Write your entire essay in English.';

const ESSAY_PT_EXTRA = new Set([
  'eu', 'fazer', 'faço', 'faco', 'rotina', 'rotinas', 'hoje', 'ontem', 'amanhã', 'amanha', 'acordo', 'acordar',
  'durmo', 'dormir', 'trabalho', 'trabalhar', 'estudo', 'estudar', 'escola', 'casa', 'dia', 'dias', 'noite',
  'manhã', 'manha', 'tarde', 'meu', 'minha', 'meus', 'minhas', 'depois', 'todo', 'todos', 'toda', 'todas',
  'mais', 'vou', 'vai', 'gosto', 'como', 'almoço', 'almoco', 'jantar', 'banho', 'semana', 'fim', 'trabalhos',
  'atividades', 'atividade', 'cedo', 'geralmente', 'às', 'ao', 'aos', 'pela', 'pelo', 'onde', 'porém', 'porem'
]);

export const findEssayPortuguese = (text) => findPortuguese(text, ESSAY_PT_EXTRA);

// ------------------------------------------------------------------ line wrapping
/**
 * Simulates how a monospace textarea (white-space: pre-wrap; overflow-wrap: break-word) wraps text
 * at `W` characters. Returns visual rows: { start, end, para, blank }.
 * Break opportunities: after spaces, after a hyphen between letters, around an em dash.
 */
export function wrapLines(text, W = CPL) {
  const rows = [];
  const paras = String(text).split('\n');
  let base = 0;
  paras.forEach((para, pi) => {
    if (!para.length) {
      rows.push({ start: base, end: base, para: pi, blank: true });
      base += 1;
      return;
    }
    let lineStart = base;
    let col = 0;
    const re = /[ \t]+|[^ \t]+/g;
    let m;
    while ((m = re.exec(para))) {
      const tok = m[0];
      const s0 = base + m.index;
      if (tok[0] === ' ' || tok[0] === '\t') {
        for (const ch of tok) col = ch === '\t' ? (Math.floor(col / 4) + 1) * 4 : col + 1;
        continue; // trailing spaces "hang" and never force a new row
      }
      // split the word at its own break opportunities
      const pieces = tok.split(/(?<=[A-Za-z]-)(?=[A-Za-z])|(?<=—)|(?=—)/).filter(Boolean);
      let s = s0;
      for (const piece of pieces) {
        let L = piece.length;
        if (col > 0 && col + L > W) {
          rows.push({ start: lineStart, end: s, para: pi });
          lineStart = s; col = 0;
        }
        while (col === 0 && L > W) { // a single word longer than the line is broken
          rows.push({ start: lineStart, end: s + W, para: pi });
          s += W; L -= W; lineStart = s;
        }
        col += L;
        s += L;
      }
    }
    rows.push({ start: lineStart, end: base + para.length, para: pi });
    base += para.length + 1;
  });
  for (const r of rows) r.blank = !String(text).slice(r.start, r.end).trim();
  return rows;
}

/** Counts used by the editor. Blank rows are shown but never counted. */
export function lineStats(text) {
  const rows = wrapLines(text);
  let n = 0;
  const numbers = rows.map((r) => (r.blank ? 0 : ++n));
  return {
    rows,
    numbers,                     // per visual row: counted line number, 0 for blank rows
    counted: n,
    words: wordCount(text),
    chars: String(text).length
  };
}

export function validateForSubmit(text) {
  const t = String(text);
  if (!t.trim()) return { ok: false, error: 'Write your essay first.' };
  const pt = findEssayPortuguese(t);
  if (pt.length) return { ok: false, error: ESSAY_PT_MESSAGE, portuguese: pt };
  const st = lineStats(t);
  if (st.counted < MIN_LINES) return { ok: false, error: `Too short: ${st.counted}/${MIN_LINES} lines. Write at least ${MIN_LINES} lines.` };
  if (st.counted > MAX_LINES) return { ok: false, error: `Too long: ${st.counted}/${MAX_LINES} lines. Keep it to ${MAX_LINES} lines or fewer.` };
  if (st.words / st.counted < MIN_AVG_WORDS) return { ok: false, error: 'Fill your lines: write full sentences, not just a few words per line.' };
  return { ok: true, stats: st };
}

// ------------------------------------------------------------------ vocabulary
const STOP = new Set(`a about above across after again against all almost also always am among an and another any are around as at away
be because been before being below between both but by can could did do does doing done down during each early either else enough even
ever every everyone few for from further get gets getting go goes going got had has have having he her here hers herself him himself his how
i if in into is it its itself just less let lot lots made make makes many may me might more most much must my myself near need never no nor
not now of off often on once one only or other others our ours out over own people per quite rather really said same say says see she should
simply since so some someone something sometimes still such take takes than that the their theirs them themselves then there these they thing
things this those though through thus to too under until up upon us usually very want was way we well were what when where whether which while
who whom whose why will with within without would yet you your yours describe describing write explain also become becomes begin begins come
comes notice follow typical quick short useful important completely small lot shows show value values who
day days class like time simple start change changes save focus tasks goals energy moments prefer
making series book attend help used use lot`.split(/\s+/));

/** Light stemmer so "cook / cooks / cooking / cooked" and "study / studies / studied" match. */
export function stem(word) {
  let w = word.toLowerCase().replace(/['’]s$/, '');
  if (w.length > 4 && /ie[sd]$/.test(w)) w = w.slice(0, -3) + 'y';
  else if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  else if (w.length > 4 && /(ss|x|ch|sh)es$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  if (/([b-df-hj-np-tv-z])\1$/.test(w) && !/(ll|ss|zz|ff)$/.test(w)) w = w.slice(0, -1);
  if (w.length > 3 && w.endsWith('e')) w = w.slice(0, -1);
  return w;
}

const wordsOf = (text) => [...String(text).matchAll(/[A-Za-z]+(?:['’][A-Za-z]+)?/g)];
const joinEveryDay = (text) => String(text).replace(/\bevery\s+day\b/gi, (m) => m.replace(/\s/g, '\u0000'));

/** Key content words from the topic (weighted) and both motivational texts. */
export function extractKeywords(prompt, limit = 24) {
  const sources = [
    { tag: 'Topic', text: prompt.topic, weight: 3 },
    ...prompt.texts.map((t, i) => ({ tag: `Text ${i + 1}`, text: t.body, weight: 1 }))
  ];
  const map = new Map();
  for (const [si, src] of sources.entries()) {
    let rank = 0;
    for (const [w] of wordsOf(src.text)) {
      const lw = w.toLowerCase();
      if (lw.length < 3 || STOP.has(lw) || lw.includes("'") || lw.includes('’')) continue;
      const s = stem(lw);
      if (!map.has(s)) map.set(s, { word: lw, stem: s, sources: new Set(), score: 0, rank: rank++, si });
      const e = map.get(s);
      e.score += src.weight;
      e.sources.add(src.tag);
      if (lw.length < e.word.length) e.word = lw;
    }
  }
  return [...map.values()]
    .map((e) => ({ ...e, score: e.score + (e.sources.size > 1 ? 1 : 0), sources: [...e.sources] }))
    // equal scores alternate between Text 1 and Text 2 so both sources are represented
    .sort((a, b) => b.score - a.score || a.rank - b.rank || a.si - b.si)
    .slice(0, limit);
}

// ------------------------------------------------------------------ grammar data
const ADV = 'always|usually|often|sometimes|rarely|never|also|still|just|really|normally|generally|seldom';
const VERBS = ['go', 'work', 'wake', 'get', 'have', 'do', 'study', 'watch', 'take', 'eat', 'drink', 'play', 'live', 'like',
  'start', 'finish', 'leave', 'come', 'cook', 'clean', 'read', 'make', 'walk', 'drive', 'sleep', 'help', 'need', 'want',
  'love', 'use', 'spend', 'try', 'catch', 'brush', 'wash', 'listen', 'talk', 'call', 'visit', 'buy', 'arrive', 'return',
  'begin', 'run', 'write', 'teach', 'prefer', 'enjoy', 'stay', 'feel', 'meet', 'open', 'close', 'prepare', 'practice',
  'exercise', 'relax', 'rest', 'check', 'know', 'think', 'give', 'find', 'shop', 'dance', 'swim', 'travel', 'chat'];
const IRREGULAR = { go: 'went', get: 'got', have: 'had', do: 'did', take: 'took', eat: 'ate', drink: 'drank', come: 'came',
  leave: 'left', make: 'made', drive: 'drove', sleep: 'slept', read: 'read', spend: 'spent', catch: 'caught', buy: 'bought',
  begin: 'began', run: 'ran', write: 'wrote', teach: 'taught', feel: 'felt', meet: 'met', know: 'knew', think: 'thought',
  give: 'gave', find: 'found', wake: 'woke', swim: 'swam', say: 'said', see: 'saw', tell: 'told', bring: 'brought', keep: 'kept' };
const DOUBLE = new Set(['shop', 'stop', 'plan', 'chat', 'jog', 'travel']);

export function thirdPerson(v) {
  if (v === 'have') return 'has';
  if (v === 'do') return 'does';
  if (/[^aeiou]y$/.test(v)) return v.slice(0, -1) + 'ies';
  if (/(s|x|z|ch|sh|o)$/.test(v)) return v + 'es';
  return v + 's';
}
function regularPast(v) {
  if (/[^aeiou]y$/.test(v)) return v.slice(0, -1) + 'ied';
  if (v.endsWith('e')) return v + 'd';
  if (DOUBLE.has(v)) return v + v.slice(-1) + 'ed';
  return v + 'ed';
}
const pastOf = (v) => IRREGULAR[v] || regularPast(v);

const BASE = new Set(VERBS);
const S_FORM = new Map(VERBS.map((v) => [thirdPerson(v), v]));
const PAST = new Map(VERBS.map((v) => [pastOf(v), v]));
const WRONG_PAST = new Map();
for (const [base, past] of Object.entries(IRREGULAR)) {
  [base + 'ed', base.endsWith('e') ? base + 'd' : null, past + 'ed'].forEach((f) => { if (f && f !== past) WRONG_PAST.set(f, past); });
}
Object.entries({ studyed: 'studied', plaied: 'played', stoped: 'stopped', cryed: 'cried', tryed: 'tried', enjoied: 'enjoyed',
  shoped: 'shopped', chated: 'chatted', swimmed: 'swam', bringed: 'brought', keeped: 'kept', tellt: 'told' })
  .forEach(([k, v]) => WRONG_PAST.set(k, v));

const alt = (iter) => [...iter].sort((a, b) => b.length - a.length).join('|');
const RX_BASE = alt(BASE);
const RX_S = alt(S_FORM.keys());
const RX_PAST = alt(PAST.keys());
const SING_NOUNS = 'mother|father|mom|mum|dad|brother|sister|friend|boss|teacher|wife|husband|son|daughter|grandmother|grandfather|grandma|grandpa|aunt|uncle|cousin|neighbor|neighbour|dog|cat|roommate|partner';
const BLOCKERS = new Set(['does', 'did', "doesn't", "didn't", 'do', "don't", 'can', 'could', 'will', 'would', 'should', 'must',
  'may', 'might', 'let', 'lets', 'make', 'makes', 'made', 'help', 'helps', 'helped', 'watch', 'watched', 'see', 'saw', 'hear',
  'heard', 'to', "won't", "can't", "couldn't", "wouldn't", "shouldn't", 'have', 'has', 'had', 'not']);
const DAYS = 'monday|tuesday|wednesday|thursday|friday|saturday|sunday';
const MONTHS = 'january|february|march|april|may|june|july|august|september|october|november|december';

function prevWord(text, idx) {
  const m = text.slice(0, idx).match(/([A-Za-z'’]+)[\s,]*$/);
  return m ? m[1].toLowerCase().replace('’', "'") : '';
}

function scan(text, re, fn) {
  for (const m of text.matchAll(re)) fn(m);
}

// ------------------------------------------------------------------ checks
function mechanicsIssues(text) {
  const out = [];
  const add = (start, end, msg) => out.push({ area: 'mechanics', start, end, msg });

  scan(text, /(^|[^A-Za-z0-9'’.])(i)(?=$|[^A-Za-z0-9.]|['’](?:m|ve|ll|d)\b)/g, (m) => {
    const s = m.index + m[1].length;
    add(s, s + 1, 'Write the pronoun “I” as a capital letter.');
  });
  scan(text, /(?<=\S) {2,}(?=\S)/g, (m) => add(m.index, m.index + m[0].length, 'Repeated spaces — use a single space.'));
  scan(text, /(?<=[A-Za-z]) +[,.!?;:](?=\s|$)/g, (m) => add(m.index, m.index + m[0].length, 'No space before punctuation.'));
  scan(text, /[,;!?](?=[A-Za-z])|(?<=[a-z]{2})\.(?=[A-Z])/g, (m) => add(m.index, m.index + 1, 'Add a space after punctuation.'));
  scan(text, /\b([A-Za-z]+)\s+\1\b/gi, (m) => {
    if (!/^(that|had)$/i.test(m[1])) add(m.index, m.index + m[0].length, `Repeated word: “${m[1]}”.`);
  });

  // paragraph ends and sentence starts
  let base = 0;
  for (const para of text.split('\n')) {
    const trimmed = para.replace(/\s+$/, '');
    if (trimmed.trim()) {
      if (!/[.!?…"”')\]]$/.test(trimmed)) {
        const lastWord = trimmed.match(/(\S+)$/);
        const s = base + trimmed.length - lastWord[1].length;
        add(s, base + trimmed.length, 'Missing end punctuation — finish this sentence with a period.');
      }
      scan(para, /(^\s*|[.!?]["”')]?\s+)([a-z])/g, (m) => {
        const pos = m.index + m[1].length;
        if (/\b(a\.m|p\.m|e\.g|i\.e|etc|vs)\.\s+$/i.test(para.slice(0, pos))) return;
        if (para[pos] === 'i' && !/[a-z]/i.test(para[pos + 1] || '')) return; // already flagged as lowercase "i"
        add(base + pos, base + pos + 1, 'Start each sentence with a capital letter.');
      });
    }
    base += para.length + 1;
  }
  return out;
}

function grammarIssues(text) {
  const out = [];
  const good = { present3: 0, past: 0, freq: 0, prep: 0 };
  const add = (area, start, end, msg) => out.push({ area, start, end, msg });
  let presentVerbs = 0;
  let pastVerbs = 0;

  // --- Simple Present, 3rd person singular
  const subj3 = new RegExp(`\\b(he|she|it|(?:my|his|her|our|their|your)\\s+(?:${SING_NOUNS}))\\s+(?:(?:${ADV})\\s+)?(${RX_BASE})\\b`, 'gi');
  scan(text, subj3, (m) => {
    if (BLOCKERS.has(prevWord(text, m.index))) return;
    const verb = m[2].toLowerCase();
    const s = m.index + m[0].length - m[2].length;
    add('present3', s, s + m[2].length, `With he/she/it, add -s: “${thirdPerson(verb)}”, not “${verb}”.`);
  });
  scan(text, new RegExp(`\\b(he|she|it|(?:my|his|her|our|their|your)\\s+(?:${SING_NOUNS}))\\s+(?:(?:${ADV})\\s+)?(${RX_S})\\b`, 'gi'), () => { good.present3++; presentVerbs++; });
  scan(text, /\b(he|she|it)\s+(don't|do not)\b/gi, (m) => {
    const s = m.index + m[1].length + 1;
    add('present3', s, m.index + m[0].length, 'Use “doesn’t” with he/she/it.');
  });
  scan(text, new RegExp(`\\b(i|you|we|they)\\s+(?:(?:${ADV})\\s+)?(${RX_S})\\b`, 'gi'), (m) => {
    const prev = prevWord(text, m.index);
    if (BLOCKERS.has(prev)) return;
    const s = m.index + m[0].length - m[2].length;
    add('present3', s, s + m[2].length, `No -s with I/you/we/they: use “${S_FORM.get(m[2].toLowerCase())}”.`);
  });
  scan(text, new RegExp(`\\b(i|you|we|they)\\s+(?:(?:${ADV})\\s+)?(${RX_BASE})\\b`, 'gi'), (m) => {
    if (!BLOCKERS.has(prevWord(text, m.index))) presentVerbs++;
  });
  // auxiliary + wrong verb form: "does she works", "didn't went"
  scan(text, new RegExp(`\\b(does|doesn't|does not|did|didn't|did not)\\s+(?:(?:he|she|it|i|you|we|they|not)\\s+)?(?:(?:${ADV})\\s+)?(${RX_S}|${RX_PAST})\\b`, 'gi'), (m) => {
    const w = m[2].toLowerCase();
    const base = S_FORM.get(w) || PAST.get(w);
    if (!base || w === base) return;
    const s = m.index + m[0].length - m[2].length;
    const area = /^did/i.test(m[1]) ? 'past' : 'present3';
    add(area, s, s + m[2].length, `After “${m[1].toLowerCase()}”, use the base form: “${base}”.`);
  });

  // --- Simple Past
  scan(text, /\b[A-Za-z]+\b/g, (m) => {
    const w = m[0].toLowerCase();
    if (WRONG_PAST.has(w)) add('past', m.index, m.index + m[0].length, `Irregular/spelling: the past form is “${WRONG_PAST.get(w)}”.`);
  });
  scan(text, new RegExp(`\\b(i|you|he|she|it|we|they)\\s+(?:(?:${ADV})\\s+)?(${RX_PAST})\\b`, 'gi'), () => { good.past++; pastVerbs++; });

  // --- Adverbs of frequency
  scan(text, /\b(always|usually|often|sometimes|rarely|never|seldom)\b/gi, () => good.freq++);
  scan(text, /\b(always|usually|often|rarely|never|seldom)\s+(am|is|are|was|were)\b/gi, (m) => {
    add('freq', m.index, m.index + m[0].length, `Put the adverb after “to be”: “${m[2].toLowerCase()} ${m[1].toLowerCase()}”.`);
  });
  const mainVerbForms = alt([...BASE, ...S_FORM.keys(), ...PAST.keys()].filter((v) => !/^(have|has|had|do|does|did)$/.test(v)));
  scan(text, new RegExp(`\\b(${mainVerbForms})\\s+(always|usually|often|rarely|never|seldom)\\b`, 'gi'), (m) => {
    add('freq', m.index, m.index + m[0].length, `Put the adverb before the main verb: “${m[2].toLowerCase()} ${m[1].toLowerCase()}”.`);
  });

  // --- Prepositions of time and place
  const prep = (re, msg) => scan(text, re, (m) => add('prep', m.index, m.index + m[0].length, typeof msg === 'function' ? msg(m) : msg));
  prep(new RegExp(`\\b(in|at)\\s+(${DAYS})s?\\b`, 'gi'), (m) => `Use “on” with days: “on ${m[2][0].toUpperCase()}${m[2].slice(1).toLowerCase()}”.`);
  prep(/\b(on|at)\s+the\s+(morning|afternoon|evening)\b(?!\s+of)/gi, (m) => `Use “in the ${m[2].toLowerCase()}”.`);
  prep(/\b(in|on)\s+(night|noon|midnight|lunchtime|bedtime|dawn|sunrise|sunset)\b/gi, (m) => `Use “at ${m[2].toLowerCase()}”.`);
  prep(/\b(in|on)\s+(\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?|o['’]clock|h\b)|\d{1,2}:\d{2})/gi, (m) => `Use “at” with clock times: “at ${m[2].trim()}”.`);
  prep(new RegExp(`\\bat\\s+(${MONTHS}|summer|winter|spring|autumn)\\b`, 'gi'), (m) => `Use “in” with months and seasons: “in ${m[1]}”.`);
  prep(/\bon\s+(summer|winter|spring|autumn)\b/gi, (m) => `Use “in” with seasons: “in ${m[1].toLowerCase()}”.`);
  prep(/\bin\s+home\b/gi, 'Say “at home”.');
  prep(/\b(go|goes|went|come|comes|came|get|gets|got|arrive|arrives|arrived)\s+to\s+home\b/gi, (m) => `No “to” before home: “${m[1]} home”.`);
  prep(/\bin\s+the\s+weekends?\b/gi, 'Say “on the weekend” (US) or “at the weekend” (UK).');

  scan(text, new RegExp(`\\b(on\\s+(?:${DAYS})s?|in\\s+the\\s+(?:morning|afternoon|evening)|at\\s+(?:\\d|night|noon|midnight|home|work|lunchtime)|on\\s+(?:the\\s+)?weekends?|in\\s+(?:${MONTHS}|summer|winter|spring|autumn))`, 'gi'), () => good.prep++);

  return { issues: out, good, presentVerbs, pastVerbs };
}

// ------------------------------------------------------------------ evaluation
const AREAS = [
  { id: 'present3', title: 'Simple Present · he/she/it', hint: 'he works, she goes, it has; doesn’t + base verb' },
  { id: 'past', title: 'Simple Past', hint: 'regular -ed / -ied, irregular forms, did + base verb' },
  { id: 'freq', title: 'Adverbs of frequency', hint: 'before main verbs, after “to be”' },
  { id: 'prep', title: 'Prepositions in · on · at', hint: 'in the morning, on Monday, at 7 a.m.' }
];

function dedupe(issues) {
  issues.sort((a, b) => a.start - b.start || b.end - a.end);
  const out = [];
  for (const i of issues) {
    const last = out[out.length - 1];
    if (last && i.start < last.end && i.area === last.area) continue;
    out.push(i);
  }
  return out;
}

export function evaluate(text, prompt) {
  const st = lineStats(text);
  const rowOf = (pos) => {
    let idx = 0;
    for (let i = 0; i < st.rows.length; i++) if (st.rows[i].start <= pos) idx = i;
    return idx;
  };
  const lineNo = (pos) => {
    const r = rowOf(pos);
    for (let i = r; i >= 0; i--) if (st.numbers[i]) return st.numbers[i];
    return 1;
  };

  // 1 · structure
  const paragraphs = [];
  let base = 0;
  String(text).split('\n').forEach((p, pi) => {
    if (p.trim()) {
      const rows = st.rows.filter((r) => r.para === pi && !r.blank).length;
      paragraphs.push({ index: paragraphs.length + 1, lines: rows, words: wordCount(p), preview: p.trim().slice(0, 60) });
    }
    base += p.length + 1;
  });
  const inRange = st.counted >= MIN_LINES && st.counted <= MAX_LINES;
  const sentences = (String(text).match(/[^.!?]+[.!?]+/g) || []).length;
  const structNotes = [];
  if (paragraphs.length === 1) structNotes.push('Split your essay into paragraphs: an introduction, the body (your routine) and a conclusion.');
  else if (paragraphs.length === 2) structNotes.push('Two paragraphs — try three: introduction, body and conclusion.');
  else structNotes.push(`Good organization: ${paragraphs.length} paragraphs.`);
  paragraphs.filter((p) => p.lines > 12).forEach((p) => structNotes.push(`Paragraph ${p.index} is long (${p.lines} lines) — consider splitting it.`));
  const connectors = [...new Set((String(text).match(/\b(first|then|after that|afterwards|later|next|finally|in the end|before|after|while|because|but|however|also)\b/gi) || []).map((w) => w.toLowerCase()))];
  if (connectors.length < 3) structNotes.push('Use more sequence words to connect your ideas: first, then, after that, finally.');
  const structureScore = (inRange ? 15 : 0) + (paragraphs.length >= 3 ? 10 : paragraphs.length === 2 ? 6 : 2);

  // 2 · topic & source alignment
  const keywords = extractKeywords(prompt);
  const essayStems = new Map(); // stem -> [ranges]
  const joined = joinEveryDay(text);
  for (const m of joined.matchAll(/[A-Za-z\u0000]+/g)) {
    const w = m[0].replace(/\u0000/g, '');
    const s = stem(w);
    if (!essayStems.has(s)) essayStems.set(s, []);
    essayStems.get(s).push({ start: m.index, end: m.index + m[0].length });
  }
  const kwRanges = [];
  keywords.forEach((k) => {
    const hits = essayStems.get(k.stem);
    k.used = !!hits;
    if (hits) hits.forEach((h) => kwRanges.push({ ...h, kind: 'kw', title: `Topic word: ${k.word}` }));
  });
  const used = keywords.filter((k) => k.used).length;
  const alignNotes = [];
  if (used < 3) alignNotes.push('Few links to the topic — describe more of your own daily activities.');
  else if (used >= 10) alignNotes.push('Rich topic vocabulary — great use of the texts for ideas.');
  else alignNotes.push('Good connection to the topic. Add a few more words from the texts to enrich it.');
  const suggestions = keywords.filter((k) => !k.used).slice(0, 6).map((k) => k.word);
  const alignmentScore = Math.round(Math.min(used / 8, 1) * 25);

  // 3 · grammar & mechanics
  const mech = dedupe(mechanicsIssues(text));
  const gram = grammarIssues(text);
  const gIssues = dedupe(gram.issues);
  const tips = [];
  if (gram.presentVerbs >= 2 && gram.pastVerbs >= 2) {
    tips.push(`You used present (${gram.presentVerbs}) and past (${gram.pastVerbs}) verbs. Routines usually go in the Simple Present — make sure each change of tense is intentional.`);
  }
  if (!gram.good.freq) tips.push('Add adverbs of frequency (always, usually, sometimes, never) to describe how often you do things.');
  if (!gram.good.prep) tips.push('Add time expressions with prepositions: in the morning, on Mondays, at 7 a.m.');
  (String(text).match(/[^.!?]+[.!?]+/g) || []).forEach((s) => {
    if (wordCount(s) > 35) tips.push(`A very long sentence (${wordCount(s)} words) — split it for clarity: “${s.trim().slice(0, 50)}…”`);
  });
  const withLine = (i) => ({ ...i, line: lineNo(i.start), snippet: String(text).slice(i.start, i.end) });
  const mechanicsScore = Math.max(0, 25 - 3 * mech.length);
  const grammarScore = Math.max(0, 25 - 4 * gIssues.length);

  const score = structureScore + alignmentScore + mechanicsScore + grammarScore;
  return {
    stats: { lines: st.counted, words: st.words, chars: st.chars, sentences, inRange },
    rows: st.rows,
    numbers: st.numbers,
    structure: { score: structureScore, max: 25, paragraphs, notes: structNotes, connectors },
    alignment: { score: alignmentScore, max: 25, keywords, used, total: keywords.length, notes: alignNotes, suggestions, ranges: kwRanges },
    mechanics: { score: mechanicsScore, max: 25, issues: mech.map(withLine) },
    grammar: {
      score: grammarScore, max: 25, tips,
      areas: AREAS.map((a) => ({ ...a, good: gram.good[a.id], issues: gIssues.filter((i) => i.area === a.id).map(withLine) }))
    },
    score,
    label: score >= 85 ? 'Excellent' : score >= 70 ? 'Strong draft' : score >= 50 ? 'Good start' : 'Keep practicing'
  };
}
