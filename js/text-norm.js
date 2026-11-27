// Offline English text normalization for answer checking.
// Turns free text into comparable tokens: lowercase, smart quotes fixed, contractions expanded,
// "3rd" → "third", hyphens split ("-es" → "es", "in-law" → "in law"), plurals/verb endings stemmed,
// and every token keeps the character range it came from (so the UI can highlight the original text).

const CONTRACTIONS = {
  "don't": 'do not', "doesn't": 'does not', "didn't": 'did not',
  "isn't": 'is not', "aren't": 'are not', "wasn't": 'was not', "weren't": 'were not',
  "can't": 'can not', cannot: 'can not', "won't": 'will not', "wouldn't": 'would not',
  "shouldn't": 'should not', "couldn't": 'could not', "mustn't": 'must not',
  "haven't": 'have not', "hasn't": 'has not', "hadn't": 'had not',
  "it's": 'it is', "he's": 'he is', "she's": 'she is', "that's": 'that is', "there's": 'there is',
  "what's": 'what is', "who's": 'who is', "here's": 'here is', "let's": 'let us',
  "they're": 'they are', "we're": 'we are', "you're": 'you are',
  "i'm": 'i am', "i've": 'i have', "i'll": 'i will', "i'd": 'i would',
  "you've": 'you have', "we've": 'we have', "they've": 'they have',
  "you'll": 'you will', "he'll": 'he will', "she'll": 'she will', "they'll": 'they will', "we'll": 'we will',
  // apostrophe forgotten
  dont: 'do not', doesnt: 'does not', didnt: 'did not', isnt: 'is not', arent: 'are not', wasnt: 'was not',
  werent: 'were not', cant: 'can not', havent: 'have not', hasnt: 'has not', shouldnt: 'should not',
  couldnt: 'could not', wouldnt: 'would not', im: 'i am', ive: 'i have', theyre: 'they are', youre: 'you are'
};

const NUMBER_WORDS = { '1st': 'first', '2nd': 'second', '3rd': 'third', '3th': 'third' };

// Words that must never be stemmed: their endings are meaningful (does ≠ do, has ≠ ha, is ≠ i).
const KEEP = new Set(['does', 'is', 'has', 'was', 'his', 'its', 'this', 'us', 'as', 'yes', 'plus', 'bus', 'gas',
  'always', 'sometimes', 'perhaps', 'news', 'less', 'unless', 'thus', 'christmas', 'class', 'glass', 'ies', 'es', 'ed',
  'during', 'morning', 'evening', 'nothing', 'something', 'everything', 'thing', 'king', 'ring', 'sing', 'bring',
  'need', 'speed', 'feed', 'seed', 'indeed', 'used']);

/** Light stemmer: verbs/nouns/plurals collapse to one form (verbs → verb, prepositions → preposition, cooks/cooked/cooking → cook). */
export function stem(word) {
  let w = word;
  if (w.length <= 3 || KEEP.has(w)) return w;
  if (/ies$/.test(w) && w.length > 4) w = w.slice(0, -3) + 'y';
  else if (/ied$/.test(w) && w.length > 4) w = w.slice(0, -3) + 'y';
  else if (w.endsWith('ing') && w.length > 5) w = w.slice(0, -3);
  else if (w.endsWith('ed') && w.length > 4) w = w.slice(0, -2);
  else if (/(ss|x|ch|sh|z)es$/.test(w)) w = w.slice(0, -2);
  else if (w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') && !w.endsWith('is')) w = w.slice(0, -1);
  // undouble after a removed suffix (stopped → stopp → stop), but leave short roots alone (add, egg)
  if (w.length > 4 && w !== word && /([b-df-hj-np-tv-z])\1$/.test(w) && !/(ll|ss|zz|ff)$/.test(w)) w = w.slice(0, -1);
  if (w.length > 3 && w.endsWith('e')) w = w.slice(0, -1);
  return w;
}

/**
 * Tokenize with positions. Returns [{ w, s, start, end }] where w = normalized word, s = stem,
 * start/end = range in the ORIGINAL text (contraction parts share their source range).
 */
export function tokenize(text) {
  const src = String(text);
  const out = [];
  const re = /[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu;
  let m;
  while ((m = re.exec(src))) {
    const start = m.index;
    const end = start + m[0].length;
    let raw = m[0].toLowerCase().replace(/’/g, "'");
    if (CONTRACTIONS[raw]) {
      for (const w of CONTRACTIONS[raw].split(' ')) out.push({ w, s: stem(w), start, end });
      continue;
    }
    if (NUMBER_WORDS[raw]) raw = NUMBER_WORDS[raw];
    raw = raw.replace(/'s$/, '').replace(/'/g, ''); // possessive: father's → father
    if (!raw) continue;
    out.push({ w: raw, s: stem(raw), start, end });
  }
  return out;
}

/** A keyword phrase as a list of stems (same pipeline as the answer text). */
export const phraseStems = (phrase) => tokenize(phrase).map((t) => t.s);

function within1(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else if (a[i + 1] === b[j] && a[i] === b[j + 1]) { i += 2; j += 2; } // swapped letters
    else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/** Stem equality, tolerating one typo in longer words (irregualr, prepostion, infinitve). */
export function stemMatch(a, b) {
  if (a === b) return true;
  return a.length >= 6 && b.length >= 6 && within1(a, b);
}

/** Find every occurrence of a phrase (list of stems) in the token list. Returns [start, end] ranges. */
export function findPhrase(tokens, stems) {
  const hits = [];
  if (!stems.length) return hits;
  for (let i = 0; i + stems.length <= tokens.length; i++) {
    let ok = true;
    for (let k = 0; k < stems.length; k++) {
      if (!stemMatch(tokens[i + k].s, stems[k])) { ok = false; break; }
    }
    if (ok) hits.push([tokens[i].start, tokens[i + stems.length - 1].end]);
  }
  return hits;
}
