import * as sfx from './audio.js';
import { store, todayKey, yesterdayKey } from './storage.js';
import { checkJustify, detectPortuguese, escapeHTML, wordCount, PT_MESSAGE } from './validator.js';
import { openEssay } from './essay.js';
import * as focus from './focus-audio.js';
import { bindFocusUI } from './focus-ui.js';
import { loadBank, buildDaily, buildDrill, prepare, TOPICS, TYPE_LABEL, RANKS, qualifies, rankRequirement } from './session.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const els = {
  stage: $('#stage'), hud: $('#hud'), progress: $('#progress'), fill: $('#progressFill'),
  qlabel: $('#qLabel'), name: $('#hudName'), combo: $('#combo'), mult: $('#comboMult'),
  score: $('#score'), sound: $('#soundBtn'), essay: $('#essayBtn'), flash: $('#flash'), burst: $('#burst'), floats: $('#floats')
};

const PRAISE = ['Correct!', 'Nailed it!', 'Exactly right!', 'Sharp!', 'Spot on!', 'Perfect!'];
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const state = store.load();
let bank = null;
let S = null;          // running session
let current = null;    // mounted slot element
let busy = false;      // true while a card transition runs
let mode = 'cards';    // 'cards' | 'essay'

sfx.setEnabled(state.sound);
focus.initFocusAudio(state.focus, (prefs) => { state.focus = prefs; store.save(state); });
rollDaily();
init();

// ---------------------------------------------------------------- boot
async function init() {
  registerSW();
  bindGlobalInput();
  bindFocusUI();
  renderSoundBtn();
  try {
    bank = await loadBank();
  } catch (err) {
    mount(messageCard('Could not load the question bank',
      'Open the app through a local web server (see README) so the browser can read data/questions.json.'));
    return;
  }
  if (!state.name) renderOnboarding();
  else startDaily();
}

function registerSW() {
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    // When a new version activates, reload once so the fresh files are used.
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !reloaded) { reloaded = true; location.reload(); }
    });
    window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
  }
}

function rollDaily() {
  const t = todayKey();
  if (state.daily.date !== t) {
    state.daily = { date: t, sessions: 0, bestAcc: 0, drillDone: false, perfect: false };
    store.save(state);
  }
}

const effectiveDayStreak = () =>
  (state.lastStudyDay === todayKey() || state.lastStudyDay === yesterdayKey()) ? state.dayStreak : 0;

// ---------------------------------------------------------------- card transitions
function el(tag, cls, html) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html !== undefined) n.innerHTML = html;
  return n;
}

function mount(card) {
  const slot = el('section', 'slot below');
  slot.appendChild(card);
  els.stage.appendChild(slot);
  const old = current;
  current = slot;
  slot.getBoundingClientRect(); // commit start position
  requestAnimationFrame(() => {
    slot.classList.remove('below');
    if (old) {
      old.classList.add('above');
      old.setAttribute('aria-hidden', 'true');
      setTimeout(() => old.remove(), 800);
    }
  });
  busy = true;
  setTimeout(() => { busy = false; }, reduceMotion ? 50 : 620);
  return slot;
}

/** The HUD is visible exactly while a quiz session is on screen, so it also drives the focus soundscape. */
function setHUD(on) {
  document.body.classList.toggle('hud-on', on);
  focus.setActive(on);
}

// ---------------------------------------------------------------- onboarding
function renderOnboarding(prefill = '') {
  setHUD(false);
  const card = el('article', 'card glass onboarding', `
    <div class="card-body">
      <div class="logo" aria-hidden="true"><span></span></div>
      <p class="eyebrow">Monoglass · English</p>
      <h1 class="onb-title">What should I call you?</h1>
      <p class="muted">Grammar and vocabulary, one card at a time. No sign-up — your progress stays on this device.</p>
      <form class="onb-form" novalidate>
        <label class="sr-only" for="nameInput">Your name</label>
        <input id="nameInput" class="field" type="text" maxlength="24" autocomplete="given-name"
               placeholder="Type your name" value="${escapeHTML(prefill)}" autofocus>
        <p class="err" role="alert"></p>
        <button class="btn btn-primary" type="submit">Start studying <span aria-hidden="true">→</span></button>
      </form>
      <p class="tiny">25 cards per session · Multiple choice → True or False → Justify your answer</p>
    </div>`);
  const form = $('form', card);
  const input = $('input', card);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = input.value.replace(/\s+/g, ' ').trim();
    if (!name) {
      $('.err', card).textContent = 'Please type a name so I know what to call you.';
      shake(form); sfx.buzz();
      return;
    }
    state.name = name;
    store.save(state);
    sfx.click();
    startDaily();
  });
  mount(card);
  setTimeout(() => input.focus({ preventScroll: true }), 400);
}

// ---------------------------------------------------------------- session flow
function startDaily() {
  rollDaily();
  state.sessionNo++;
  store.save(state);
  const { seen, lastSeen, missed, sessionNo } = state;
  startSession(buildDaily(bank, { seen, lastSeen, missed, sessionNo }), 'daily');
}

/** Retry loop: only the missed questions; a wrong answer sends the card back to the end of the queue. */
function startRetry(missedQuestions) {
  startSession(buildDrill(missedQuestions), 'drill');
}

function startSession(questions, sessionMode) {
  mode = 'cards';
  S = { mode: sessionMode, questions, index: 0, streak: 0, best: 0, score: 0, shownScore: 0, results: [], answered: false, finished: false, gateTimer: 0,
        toClear: questions.length, cleared: new Set(), readPassages: new Set() };
  els.name.textContent = `Hi, ${state.name}`;
  els.progress.style.setProperty('--n', questions.length);
  els.progress.setAttribute('aria-valuemax', questions.length);
  els.progress.setAttribute('aria-label', sessionMode === 'drill' ? 'Missed questions cleared' : 'Session progress');
  setHUD(true);
  showQuestion();
}

function showQuestion() {
  clearTimeout(S.gateTimer);
  S.answered = false;
  const q = S.questions[S.index];
  const card = q.type === 'mc' ? cardMC(q) : q.type === 'tf' ? cardTF(q) : cardJY(q);
  mount(card);
  updateHUD();
}

function next() {
  if (!S || !S.answered || S.finished || busy) return;
  sfx.click();
  S.index++;
  if (S.index >= S.questions.length) finish();
  else showQuestion();
}

function multiplier() { return Math.min(Math.max(S.streak, 1), 10); }

function updateHUD() {
  if (S.mode === 'drill') {
    const n = S.cleared.size;
    els.fill.style.width = `${(n / S.toClear) * 100}%`;
    els.progress.setAttribute('aria-valuenow', n);
    els.qlabel.textContent = `Retry · ${n}/${S.toClear} cleared`;
  } else {
    const total = S.questions.length;
    const done = S.index + (S.answered ? 1 : 0);
    els.fill.style.width = `${(done / total) * 100}%`;
    els.progress.setAttribute('aria-valuenow', done);
    els.qlabel.textContent = `${Math.min(S.index + 1, total)} / ${total}`;
  }
  els.mult.textContent = `${multiplier()}x`;
  document.documentElement.style.setProperty('--glow', Math.min(S.streak / 10, 1).toFixed(2));
  els.combo.classList.toggle('hot', S.streak >= 5);
  tweenScore();
}

function tweenScore() {
  const from = S.shownScore;
  const to = S.score;
  if (from === to) { els.score.textContent = to; return; }
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min((t - t0) / 500, 1);
    const v = Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3)));
    els.score.textContent = v;
    if (k < 1) requestAnimationFrame(step);
  };
  S.shownScore = to;
  requestAnimationFrame(step);
}

// ---------------------------------------------------------------- shared card parts
function frame(q, bodyHTML) {
  const total = S.questions.length;
  return el('article', 'card glass gated', `
    <div class="card-top">
      <span class="chip">${TYPE_LABEL[q.type]}</span>
      <span class="chip ghost">${TOPICS[q.topic] || ''}</span>
      ${S.mode === 'drill'
        ? '<span class="qnum retry-tag">↻ <small>Retry</small></span>'
        : `<span class="qnum">${S.index + 1}<small>/${total}</small></span>`}
    </div>
    <div class="card-body">
      ${passageHTML(q)}
      ${bodyHTML}
      <div class="fb-slot" aria-live="polite"></div>
    </div>`);
}

function passageHTML(q) {
  const p = q.passageId && bank.passages[q.passageId];
  if (!p) return '';
  const again = S.readPassages.has(p.id);
  return `
    <section class="passage" aria-label="Reading passage">
      <div class="passage-head"><span class="eyebrow">${again ? 'Read again' : 'Read the text'}</span><span class="passage-wc">${p.words || wordCount(p.text)} words</span></div>
      <h3>${escapeHTML(p.title)}</h3>
      <p>${escapeHTML(p.text)}</p>
    </section>`;
}

const idkHTML = `<button class="btn idk-btn" type="button" data-idk data-gate aria-disabled="true" title="Shortcut: ?">I don't know</button>`;

/** "I don't know": reveal the answer, log it for review, reset the streak gently, let the user move on. */
function bindIDK(card, q, reveal) {
  $('[data-idk]', card).addEventListener('click', () => {
    if (S.answered || gateBlocked(card)) return;
    $$('[data-gate]', card).forEach((x) => x.setAttribute('aria-disabled', 'true'));
    $('[data-idk]', card).classList.add('hidden');
    const { expected, html } = reveal();
    record(card, q, false, "I don't know", expected, 'Skipped with “I don’t know”', true);
    showFeedback(card, { ok: false, kind: 'idk', title: 'No problem — here is the answer', html });
  });
}

const gateHTML = `<div class="gate" aria-hidden="true"><div class="gate-bar"><i></i></div><span class="gate-label"></span></div>`;
const blankify = (s) => escapeHTML(s).replace(/_{2,}/g, '<span class="blank"></span>');

/** Anti-speed-tap: interactive controls stay locked for a time proportional to the reading length. */
function armGate(card, text, q) {
  const p = q?.passageId && bank.passages[q.passageId];
  const fresh = p && !S.readPassages.has(p.id);
  const words = wordCount(text) + (fresh ? wordCount(p.text) : 0);
  if (p) S.readPassages.add(p.id);
  const ms = reduceMotion ? 600
    : fresh ? Math.round(Math.min(8000, Math.max(1500, 300 + words * 55)))   // a long text: ~55 ms per word, max 8 s
    : Math.round(Math.min(4200, Math.max(900, 300 + words * 140)));
  card.style.setProperty('--gate-ms', `${ms}ms`);
  const label = $('.gate-label', card);
  label.textContent = `Read first · ${words} words`;
  S.gateTimer = setTimeout(() => {
    card.classList.remove('gated');
    card.classList.add('ready');
    $$('[data-gate]', card).forEach((b) => b.removeAttribute('aria-disabled'));
    label.textContent = 'Your move';
    sfx.tick();
  }, ms + 250);
}

/** Returns true when the card is still locked (and nudges the user). */
function gateBlocked(card) {
  if (!card.classList.contains('gated')) return false;
  const g = $('.gate', card);
  g.classList.remove('nudge'); void g.offsetWidth; g.classList.add('nudge');
  return true;
}

function showFeedback(card, { ok, title, html, pts, kind }) {
  const isLast = S.index === S.questions.length - 1;
  const slot = $('.fb-slot', card);
  slot.innerHTML = `
    <div class="feedback ${ok ? 'ok' : kind === 'idk' ? 'idk' : 'no'}">
      <div class="fb-head">
        <span class="fb-icon" aria-hidden="true">${ok ? '✓' : kind === 'idk' ? '?' : '✕'}</span>
        <strong>${title}</strong>
        ${ok && pts ? `<span class="fb-pts">+${pts}</span>` : ''}
      </div>
      <div class="fb-text">${html}</div>
      ${S.mode === 'drill' ? (ok
        ? `<p class="requeue">✓ Cleared — ${S.cleared.size} of ${S.toClear} done.</p>`
        : '<p class="requeue">↻ This one comes back at the end. Get it right to clear it.</p>')
        : kind === 'idk' ? '<p class="requeue">Saved to Review Mistakes — you can practice it at the end of the session.</p>' : ''}
    </div>
    <button class="btn btn-primary next-btn" type="button">${isLast ? 'See my results' : 'Next card'} <span aria-hidden="true">↑</span></button>
    <p class="swipe-hint">swipe up · scroll · or press Enter</p>`;
  $('.next-btn', slot).addEventListener('click', next);
  requestAnimationFrame(() => {
    const c = card;
    c.scrollTo({ top: c.scrollHeight, behavior: reduceMotion ? 'auto' : 'smooth' });
  });
}

function record(card, q, ok, given, expected, note = '', soft = false) {
  S.answered = true;
  card.classList.add('answered');
  $('[data-idk]', card)?.classList.add('hidden');
  S.results.push({ q, ok, given, expected, note });
  state.seen[q.id] = (state.seen[q.id] || 0) + 1;
  state.lastSeen[q.id] = state.sessionNo;
  if (ok) delete state.missed[q.id];
  else state.missed[q.id] = { count: (state.missed[q.id]?.count || 0) + 1, at: Date.now() };
  if (S.mode === 'drill') {
    if (ok) S.cleared.add(q.id);
    else S.questions.push(prepare(q.src, q.type)); // back of the queue until it is right
  }
  let pts = 0;
  if (ok) {
    S.streak++;
    S.best = Math.max(S.best, S.streak);
    pts = 10 * multiplier();
    S.score += pts;
    sfx.chime(S.streak);
    flash('good');
    floatText(`+${pts}`);
    bump(els.combo, 'bump');
    if (S.streak % 5 === 0) setTimeout(() => comboBurst(S.streak), 250);
  } else if (soft) {
    S.streak = 0;            // gentle: streak resets, but no thud, shake or dark flash
    sfx.reveal();
  } else {
    if (S.streak >= 2) bump(els.combo, 'break');
    S.streak = 0;
    sfx.thud();
    flash('bad');
    shake(card);
    navigator.vibrate?.(40);
  }
  store.save(state);
  updateHUD();
  return pts;
}

// ---------------------------------------------------------------- card types
function cardMC(q) {
  const card = frame(q, `
    <p class="instr">Choose the best answer.</p>
    <h2 class="prompt">${blankify(q.prompt)}</h2>
    ${gateHTML}
    <div class="options">
      ${q.options.map((o, k) => `
        <button class="btn opt" type="button" data-k="${k}" data-gate aria-disabled="true">
          <kbd>${'ABCD'[k]}</kbd><span>${escapeHTML(o)}</span>
        </button>`).join('')}
    </div>
    ${idkHTML}`);
  armGate(card, `${q.prompt} ${q.options.join(' ')}`, q);
  $$('.opt', card).forEach((b) => b.addEventListener('click', () => {
    if (S.answered || gateBlocked(card)) return;
    const k = Number(b.dataset.k);
    const ok = k === q.answer;
    $$('.opt', card).forEach((x, j) => {
      x.setAttribute('aria-disabled', 'true');
      x.classList.add(j === q.answer ? 'correct' : j === k ? 'wrong' : 'dim');
    });
    const pts = record(card, q, ok, q.options[k], q.options[q.answer]);
    showFeedback(card, {
      ok, pts,
      title: ok ? pick(PRAISE) : `Answer: “${escapeHTML(q.options[q.answer])}”`,
      html: q.explanation
    });
  }));
  bindIDK(card, q, () => {
    $$('.opt', card).forEach((x, j) => { x.setAttribute('aria-disabled', 'true'); x.classList.add(j === q.answer ? 'correct' : 'dim'); });
    return { expected: q.options[q.answer], html: `<p>Answer: <b>${escapeHTML(q.options[q.answer])}</b></p>${q.explanation}` };
  });
  return card;
}

function cardTF(q) {
  const isSentence = q.kind === 'sentence';
  const card = frame(q, `
    <p class="instr">${isSentence ? 'Is this sentence grammatically correct?' : 'Is this grammar statement true?'}</p>
    <h2 class="prompt ${isSentence ? 'quote' : ''}">${escapeHTML(q.statement)}</h2>
    ${gateHTML}
    <div class="options tf">
      <button class="btn opt tf-btn" type="button" data-k="0" data-gate aria-disabled="true"><kbd>T</kbd><span>True</span></button>
      <button class="btn opt tf-btn" type="button" data-k="1" data-gate aria-disabled="true"><kbd>F</kbd><span>False</span></button>
    </div>
    ${idkHTML}`);
  armGate(card, q.statement, q);
  $$('.opt', card).forEach((b) => b.addEventListener('click', () => {
    if (S.answered || gateBlocked(card)) return;
    const choice = b.dataset.k === '0';
    const ok = choice === q.answer;
    $$('.opt', card).forEach((x) => {
      x.setAttribute('aria-disabled', 'true');
      const val = x.dataset.k === '0';
      x.classList.add(val === q.answer ? 'correct' : val === choice ? 'wrong' : 'dim');
    });
    const pts = record(card, q, ok, choice ? 'True' : 'False', q.answer ? 'True' : 'False');
    showFeedback(card, {
      ok, pts,
      title: ok ? pick(PRAISE) : `It's ${q.answer ? 'True' : 'False'}`,
      html: q.explanation
    });
  }));
  bindIDK(card, q, () => {
    $$('.opt', card).forEach((x) => { x.setAttribute('aria-disabled', 'true'); x.classList.add((x.dataset.k === '0') === q.answer ? 'correct' : 'dim'); });
    return { expected: q.answer ? 'True' : 'False', html: q.explanation };
  });
  return card;
}

function cardJY(q) {
  const card = frame(q, `
    <p class="instr">Is this sentence correct or incorrect? Choose, then explain the grammar rule in English.</p>
    <h2 class="prompt quote">${escapeHTML(q.sentence)}</h2>
    ${gateHTML}
    <div class="verdict" role="group" aria-label="Your verdict">
      <button class="btn seg" type="button" data-v="1" data-gate aria-disabled="true" aria-pressed="false">✓ Correct</button>
      <button class="btn seg" type="button" data-v="0" data-gate aria-disabled="true" aria-pressed="false">✕ Incorrect</button>
    </div>
    <div class="jy-box">
      <label class="sr-only" for="jy-${q.id}">Your explanation</label>
      <textarea id="jy-${q.id}" class="field area" rows="4" maxlength="600" spellcheck="true"
        placeholder="Explain the rule in your own words (at least ${q.minWords || 4} words)…"></textarea>
      <div class="jy-meta"><span class="wc">0 words</span><span class="err" role="alert"></span></div>
    </div>
    <div class="jy-actions">
      <button class="btn btn-primary submit" type="button" data-gate aria-disabled="true">Submit explanation</button>
      ${idkHTML}
    </div>`);
  armGate(card, `${q.sentence} Is this sentence correct or incorrect? Choose, then explain.`, q);

  let verdict = null;
  let langFlag = false;
  const ta = $('textarea', card);
  const box = $('.jy-box', card);
  const err = $('.err', card);
  const wc = $('.wc', card);

  const reject = (msg) => {
    err.textContent = msg;
    shake(box);
    sfx.buzz();
    navigator.vibrate?.(30);
  };

  ta.addEventListener('input', () => {
    const n = wordCount(ta.value);
    wc.textContent = `${n} word${n === 1 ? '' : 's'}`;
    wc.classList.toggle('ok', n >= (q.minWords || 4));
    const pt = detectPortuguese(ta.value);
    if (pt && !langFlag) reject(PT_MESSAGE);           // immediate feedback while typing
    else if (!pt && langFlag) err.textContent = '';
    langFlag = pt;
    box.classList.toggle('lang-bad', pt);
  });

  $$('.seg', card).forEach((b) => b.addEventListener('click', () => {
    if (S.answered || gateBlocked(card)) return;
    verdict = b.dataset.v === '1';
    $$('.seg', card).forEach((x) => {
      x.classList.toggle('selected', x === b);
      x.setAttribute('aria-pressed', String(x === b));
    });
    if (err.textContent.startsWith('Choose')) err.textContent = '';
    sfx.click();
  }));

  $('.submit', card).addEventListener('click', () => {
    if (S.answered || gateBlocked(card)) return;
    const res = checkJustify(ta.value, verdict, q);
    if (res.error) { reject(res.error); return; }
    err.textContent = '';
    ta.readOnly = true;
    $$('[data-gate]', card).forEach((x) => x.setAttribute('aria-disabled', 'true'));
    $('.jy-actions', card).classList.add('hidden');

    const pts = record(card, q, res.pass,
      `${verdict ? 'Correct' : 'Incorrect'} — “${ta.value.trim()}”`,
      `The sentence is ${q.correct ? 'correct' : 'incorrect'}.`,
      res.pass ? '' : !res.verdictOk ? 'Wrong verdict' : 'No grammar rule recognized in the explanation');

    const title = res.level === 'full' ? 'Great explanation!'
      : res.pass ? 'Accepted — nice explanation!'
      : !res.verdictOk ? `The sentence is actually ${q.correct ? 'correct' : 'incorrect'}`
      : 'Right verdict — now name the rule';
    const dots = res.matched.map((m) => `<i class="${m ? 'on' : ''}"></i>`).join('');
    showFeedback(card, {
      ok: res.pass, pts, title,
      html: `
        <div class="compare">
          <section class="pane">
            <h4>Your answer</h4>
            <p class="pane-verdict">You said: <b>${verdict ? 'Correct' : 'Incorrect'}</b> ${res.verdictOk ? '✓' : '✕'}</p>
            <p>${res.userHTML}</p>
          </section>
          <section class="pane model">
            <h4>Model Explanation</h4>
            <p class="pane-verdict">Sentence is: <b>${q.correct ? 'Correct' : 'Incorrect'}</b></p>
            <p>${res.modelHTML}</p>
          </section>
        </div>
        <div class="concepts"><span class="dots">${dots}</span>
          Key concepts recognized: <b>${res.hits}/${res.total}</b>${res.topicHits.length ? ` <span class="muted">· related terms: ${res.topicHits.map(escapeHTML).join(', ')}</span>` : ''}</div>
        ${res.tip ? `<p class="tip"><b>Tip</b> ${escapeHTML(res.tip)}</p>` : ''}
        <p class="legend"><mark class="hit">recognized</mark> <mark class="rel">related term</mark> <mark class="miss">could add</mark></p>`
    });
  });
  bindIDK(card, q, () => {
    ta.readOnly = true;
    $('.jy-actions', card).classList.add('hidden');
    err.textContent = '';
    return {
      expected: `The sentence is ${q.correct ? 'correct' : 'incorrect'}.`,
      html: `
        <div class="compare single">
          <section class="pane model">
            <h4>Model Explanation</h4>
            <p class="pane-verdict">Sentence is: <b>${q.correct ? 'Correct' : 'Incorrect'}</b></p>
            <p>${escapeHTML(q.model)}</p>
          </section>
        </div>`
    };
  });
  return card;
}

// ---------------------------------------------------------------- end of session
function finish() {
  S.finished = true;
  clearTimeout(S.gateTimer);
  rollDaily();
  const total = S.questions.length;
  const correct = S.results.filter((r) => r.ok).length;
  const acc = Math.round((correct / total) * 100);
  const mistakes = S.results.filter((r) => !r.ok);

  const st = state.stats;
  st.sessions++;
  st.answered += total;
  st.correct += correct;
  st.bestStreak = Math.max(st.bestStreak, S.best);

  let sessionRank = null;
  let newRanks = [];
  if (S.mode === 'daily') {
    st.bestScore = Math.max(st.bestScore, S.score);
    st.bestAcc = Math.max(st.bestAcc, acc);
    state.daily.sessions++;
    state.daily.bestAcc = Math.max(state.daily.bestAcc, acc);
    if (!mistakes.length) state.daily.perfect = true;
    const t = todayKey();
    if (state.lastStudyDay !== t) {
      state.dayStreak = state.lastStudyDay === yesterdayKey() ? state.dayStreak + 1 : 1;
      state.lastStudyDay = t;
    }
    const earned = RANKS.filter((r) => qualifies(r, acc, S.best));
    sessionRank = earned[earned.length - 1];
    newRanks = earned.filter((r) => !state.ranks.includes(r.id));
    state.ranks.push(...newRanks.map((r) => r.id));
  } else {
    state.daily.drillDone = true;
  }
  store.save(state);

  setHUD(false);
  const flawless = S.mode === 'daily' && !mistakes.length;
  document.documentElement.style.setProperty('--glow', flawless ? '1' : (acc / 100 * 0.8).toFixed(2));
  S.recapEl = S.mode === 'drill'
    ? retryRecapCard({ attempts: total })
    : recapCard({ total, correct, acc, mistakes, sessionRank, newRanks, flawless });
  mount(S.recapEl);
  if (flawless) {
    setTimeout(() => { sfx.unlock(); flash('good'); }, 650);
    setTimeout(() => { sfx.milestone(); comboBurstText('25/25', 'Flawless Session'); }, 1500);
  } else {
    setTimeout(() => (newRanks.length || S.mode === 'drill' ? sfx.unlock() : sfx.chime(3)), 650);
  }
}

function retryRecapCard({ attempts }) {
  const n = S.toClear;
  const card = el('article', 'card glass recap', `
    <div class="card-body">
      <p class="eyebrow">Retry loop complete</p>
      <h1 class="recap-title">All ${n} missed question${n === 1 ? '' : 's'} cleared, ${escapeHTML(state.name)}.</h1>
      <div class="stats">
        <div class="stat"><b>${n}/${n}</b><span>Cleared</span></div>
        <div class="stat"><b>${attempts}</b><span>Attempts</span></div>
        <div class="stat"><b>${S.best}x</b><span>Best combo</span></div>
        <div class="stat"><b>${S.score}</b><span>Score</span></div>
      </div>
      <p class="muted">${attempts === n ? 'Every one right on the first retry — great recovery.' : `${attempts - n} extra attempt${attempts - n === 1 ? '' : 's'} needed — nice persistence. Every missed question is now cleared.`}</p>
      <div class="actions">
        <button class="btn btn-primary" type="button" data-act="new">New 25-card session</button>
        <button class="btn" type="button" data-act="essay">Essay Practice</button>
      </div>
    </div>`);
  card.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act || busy) return;
    sfx.click();
    if (act === 'new') startDaily();
    if (act === 'essay') openEssayMode();
  });
  return card;
}

function recapCard({ total, correct, acc, mistakes, sessionRank, newRanks, flawless }) {
  const isDaily = S.mode === 'daily';
  const rankIdx = sessionRank ? RANKS.indexOf(sessionRank) : -1;
  const isNew = sessionRank && newRanks.includes(sessionRank);
  const d = state.daily;
  const goals = [
    { done: d.sessions >= 1, label: 'Finish a 25-card session' },
    { done: d.bestAcc >= 80, label: 'Reach 80% accuracy' },
    { done: d.drillDone || d.perfect, label: d.perfect && !d.drillDone ? 'Missed questions — nothing to fix today' : 'Clear your missed questions' }
  ];
  const goalsDone = goals.filter((g) => g.done).length;
  const streak = effectiveDayStreak();

  const card = el('article', 'card glass recap', `
    <div class="card-body">
      <p class="eyebrow">${isDaily ? 'Session complete' : 'Mistake Drill complete'}</p>
      <h1 class="recap-title">${flawless ? 'Flawless' : acc >= 80 ? 'Brilliant' : acc >= 55 ? 'Well done' : 'Good effort'}, ${escapeHTML(state.name)}.</h1>

      ${flawless ? `
      <div class="flawless" role="status">
        <div class="flawless-medal" aria-hidden="true"><span>25</span><small>/25</small></div>
        <div>
          <small>Perfect score</small>
          <strong>Flawless Session</strong>
          <em>Every answer right. Nothing to review.</em>
        </div>
      </div>` : ''}

      ${mistakes.length ? `
      <div class="actions top">
        <button class="btn btn-primary practice-btn" type="button" data-act="drill">Practice Missed Questions Now <span class="pill-n">${mistakes.length}</span></button>
      </div>` : ''}

      ${sessionRank ? `
      <div class="rank-hero ${isNew ? 'new' : ''}">
        <div class="medal" style="--t:${(rankIdx + 1) / RANKS.length}"><span>${rankIdx + 1}</span></div>
        <div>
          <small>${isNew ? 'New rank unlocked' : 'Session rank'}</small>
          <strong>${sessionRank.title}</strong>
          ${newRanks.length > 1 ? `<em>+${newRanks.length - 1} more unlocked</em>` : ''}
        </div>
      </div>` : ''}

      <div class="stats">
        <div class="stat"><b>${acc}%</b><span>Accuracy</span></div>
        <div class="stat"><b>${correct}/${total}</b><span>Correct</span></div>
        <div class="stat"><b>${S.best}x</b><span>Best combo</span></div>
        <div class="stat"><b>${S.score}</b><span>Score</span></div>
      </div>

      <section class="panel routine">
        <div class="panel-head"><h3>Daily Routine</h3><span class="pill">${goalsDone}/3 today</span></div>
        <p class="muted">Day streak: <b>${streak} day${streak === 1 ? '' : 's'}</b> · Sessions today: <b>${d.sessions}</b></p>
        <ul class="goals">
          ${goals.map((g) => `<li class="${g.done ? 'done' : ''}"><i aria-hidden="true"></i>${g.label}</li>`).join('')}
        </ul>
      </section>

      ${mistakes.length ? `
      <section class="panel">
        <div class="panel-head"><h3>Review Mistakes</h3><span class="pill">${mistakes.length}</span></div>
        <p class="muted">What you answered, the correct answer and why. Then clear them all in the retry loop.</p>
        ${mistakes.map((r) => mistakeHTML(r)).join('')}
      </section>` : ''}

      <section class="panel">
        <div class="panel-head"><h3>Rank Ladder</h3><span class="pill">${state.ranks.length}/${RANKS.length}</span></div>
        <ol class="ladder">
          ${RANKS.map((r, i) => {
            const got = state.ranks.includes(r.id);
            return `<li class="${got ? 'got' : ''} ${newRanks.includes(r) ? 'fresh' : ''}">
              <span class="medal sm" style="--t:${(i + 1) / RANKS.length}"></span>
              <span class="r-title">${got ? r.title : '— Locked —'}</span>
              <span class="r-req">${got ? 'Unlocked' : rankRequirement(r)}</span></li>`;
          }).join('')}
        </ol>
      </section>

      <div class="actions">
        ${mistakes.length ? `<button class="btn btn-primary" type="button" data-act="drill">Practice Missed Questions Now (${mistakes.length})</button>` : ''}
        <button class="btn ${mistakes.length ? '' : 'btn-primary'}" type="button" data-act="new">New 25-card session</button>
        <button class="btn" type="button" data-act="essay">Essay Practice</button>
      </div>
      <p class="foot">
        <button class="link" type="button" data-act="rename">Change name</button> ·
        <button class="link" type="button" data-act="reset">Reset all progress</button>
      </p>
    </div>`);

  card.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act || busy) return;
    sfx.click();
    if (act === 'drill') startRetry(mistakes.map((r) => r.q));
    if (act === 'new') startDaily();
    if (act === 'essay') openEssayMode();
    if (act === 'rename') renderOnboarding(state.name);
    if (act === 'reset' && confirm('Reset all progress, ranks and your name on this device?')) {
      store.reset();
      location.reload();
    }
  });
  return card;
}

function mistakeHTML(r) {
  const q = r.q;
  const prompt = q.type === 'mc' ? q.prompt : q.type === 'tf' ? q.statement : q.sentence;
  const exp = q.type === 'jy' ? `<span class="lbl">Model</span>${escapeHTML(q.model)}` : q.explanation;
  const given = r.given.length > 220 ? `${r.given.slice(0, 220)}…”` : r.given;
  return `
    <details class="mistake" open>
      <summary><span class="chip ghost">${TYPE_LABEL[q.type]}</span><span class="m-prompt">${q.passageId && bank.passages[q.passageId] ? `<small class="m-src">From “${escapeHTML(bank.passages[q.passageId].title)}”</small>` : ''}${blankify(prompt)}</span></summary>
      <div class="m-body">
        <p class="m-you"><span class="lbl">You</span>${escapeHTML(given)}</p>
        ${r.note ? `<p class="m-note">${escapeHTML(r.note)}</p>` : ''}
        <p class="m-ans"><span class="lbl">Correct</span>${escapeHTML(r.expected)}</p>
        <p class="m-exp">${exp}</p>
      </div>
    </details>`;
}

function messageCard(title, text) {
  return el('article', 'card glass', `<div class="card-body"><p class="eyebrow">Offline notice</p>
    <h1 class="onb-title">${escapeHTML(title)}</h1><p class="muted">${escapeHTML(text)}</p></div>`);
}

// ---------------------------------------------------------------- essay mode
function openEssayMode() {
  if (busy || mode === 'essay') return;
  mode = 'essay';
  if (S) clearTimeout(S.gateTimer);
  setHUD(false);
  document.documentElement.style.setProperty('--glow', '0.15');
  sfx.click();
  openEssay({ mount, state, saveState: () => store.save(state), toggleSound, onExit: exitEssayMode })
    .catch(() => { mode = 'cards'; resumeCards(); });
}

function exitEssayMode() {
  mode = 'cards';
  resumeCards();
}

/** Return to the card feed where the user left it. */
function resumeCards() {
  if (!S) { startDaily(); return; }
  if (S.finished) { setHUD(false); mount(S.recapEl); return; }
  setHUD(true);
  if (S.answered) {
    S.index++;
    if (S.index >= S.questions.length) { finish(); return; }
  }
  showQuestion();
}

function toggleSound() {
  state.sound = !state.sound;
  sfx.setEnabled(state.sound);
  store.save(state);
  renderSoundBtn();
  sfx.click();
  return state.sound;
}

// ---------------------------------------------------------------- effects
function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

function bump(node, cls) {
  node.classList.remove('bump', 'break');
  void node.offsetWidth;
  node.classList.add(cls);
}

function shake(node) {
  node.classList.remove('shake');
  void node.offsetWidth;
  node.classList.add('shake');
}

function flash(kind) {
  els.flash.className = 'flash';
  void els.flash.offsetWidth;
  els.flash.className = `flash ${kind}`;
}

function floatText(text) {
  const n = el('span', 'float-pts', text);
  els.floats.appendChild(n);
  setTimeout(() => n.remove(), 1000);
}

function comboBurstText(big, small) {
  els.burst.innerHTML = `<b>${big}</b><span>${small}</span>`;
  els.burst.classList.remove('on');
  void els.burst.offsetWidth;
  els.burst.classList.add('on');
}

function comboBurst(streak) {
  sfx.milestone();
  els.burst.innerHTML = `<b>${Math.min(streak, 10)}x</b><span>${streak} in a row</span>`;
  els.burst.classList.remove('on');
  void els.burst.offsetWidth;
  els.burst.classList.add('on');
}

function renderSoundBtn() {
  els.sound.classList.toggle('muted', !state.sound);
  els.sound.setAttribute('aria-pressed', String(state.sound));
  els.sound.setAttribute('aria-label', state.sound ? 'Mute sound' : 'Turn sound on');
}

// ---------------------------------------------------------------- input: keys, swipe, wheel
function bindGlobalInput() {
  els.sound.addEventListener('click', toggleSound);
  els.essay.addEventListener('click', openEssayMode);

  document.addEventListener('keydown', (e) => {
    if (mode !== 'cards' || !S || S.finished || !current) return;
    const card = $('.card', current);
    const tag = e.target.tagName;
    if (tag === 'TEXTAREA') {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $('.submit', card)?.click(); }
      return;
    }
    if (tag === 'INPUT') return;
    if (S.answered && ['Enter', ' ', 'ArrowDown', 'PageDown'].includes(e.key)) {
      e.preventDefault();
      next();
      return;
    }
    if (S.answered || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    const q = S.questions[S.index];
    const map = q.type === 'mc' ? { a: 0, b: 1, c: 2, d: 3, 1: 0, 2: 1, 3: 2, 4: 3 }
      : q.type === 'tf' ? { t: 0, f: 1, 1: 0, 2: 1, arrowleft: 0, arrowright: 1 } : {};
    if (e.key === '?') { $('[data-idk]', card)?.click(); return; }
    if (k in map) $$('.opt', card)[map[k]]?.click();
  });

  // Swipe up (only once answered and the card is scrolled to its end).
  let touch = null;
  const atEnd = (c) => c.scrollTop + c.clientHeight >= c.scrollHeight - 8;
  els.stage.addEventListener('touchstart', (e) => {
    const card = current && $('.card', current);
    touch = card ? { y: e.touches[0].clientY, t: performance.now(), end: atEnd(card) } : null;
  }, { passive: true });
  els.stage.addEventListener('touchend', (e) => {
    if (!touch) return;
    const dy = touch.y - e.changedTouches[0].clientY;
    const dt = performance.now() - touch.t;
    const wasEnd = touch.end;
    touch = null;
    if (dy > 70 && dt < 800 && wasEnd && mode === 'cards' && S && S.answered && !S.finished) next();
  }, { passive: true });

  // Mouse wheel / trackpad: keep scrolling past the end of an answered card.
  let wheelAcc = 0;
  window.addEventListener('wheel', (e) => {
    const card = current && $('.card', current);
    if (mode !== 'cards' || !card || !S || !S.answered || S.finished || busy || !atEnd(card) || e.deltaY <= 0) { wheelAcc = 0; return; }
    wheelAcc += e.deltaY;
    if (wheelAcc > 220) { wheelAcc = 0; next(); }
  }, { passive: true });
}
