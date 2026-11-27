// Essay Practice mode: editor → offline feedback → self-review checklist → saved history.
import * as sfx from './audio.js';
import { escapeHTML } from './validator.js';
import { essayStore, todayKey, yesterdayKey } from './storage.js';
import {
  CPL, MIN_LINES, MAX_LINES, ESSAY_PT_MESSAGE, findEssayPortuguese, lineStats, validateForSubmit, evaluate
} from './essay-engine.js';

const CHECKLIST = [
  'Did I use correct prepositions (in, on, at)?',
  'Did I keep verb tenses consistent?',
  'Did I add -s / -es for he, she and it?',
  'Did I start sentences with a capital letter and end them with punctuation?',
  'Did I explain my ideas clearly?'
];

const SOUND_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
  <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/>
  <path class="wave" d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/>
  <path class="slash" d="M16 9l6 6M22 9l-6 6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`;

const GUTTER = 30;   // px, line-number column
const SHEET_PAD = 12; // px, horizontal padding inside the sheet

let ctx = null;
let prompt = null;
let refit = null; // re-measure callback for the visible card (window resize)

const $ = (s, r) => r.querySelector(s);
const $$ = (s, r) => [...r.querySelectorAll(s)];
const el = (tag, cls, html) => { const n = document.createElement(tag); n.className = cls; n.innerHTML = html; return n; };

window.addEventListener('resize', () => refit && refit());

export async function openEssay(context) {
  ctx = context;
  if (!prompt) {
    const res = await fetch('./data/essay.json');
    prompt = (await res.json()).prompts[0];
  }
  showEditor(essayStore.getDraft());
}

// ---------------------------------------------------------------- shared bits
function topBar(backLabel, chip) {
  const st = ctx.state.essay;
  const streak = currentStreak();
  return `
    <div class="card-top essay-top">
      <button class="btn pill-btn" type="button" data-act="back">← ${backLabel}</button>
      <span class="chip">${chip}</span>
      <span class="xp-pill" title="Essay XP and daily essay streak"><b>${st.xp}</b> XP · ${streak}d streak</span>
      <button class="icon-btn ${ctx.state.sound ? '' : 'muted'}" type="button" data-act="sound" aria-label="Toggle sound">${SOUND_SVG}</button>
    </div>`;
}

function bindTop(card, onBack) {
  $('[data-act="back"]', card).addEventListener('click', () => { sfx.click(); onBack(); });
  $('[data-act="sound"]', card).addEventListener('click', (e) => {
    const on = ctx.toggleSound();
    e.currentTarget.classList.toggle('muted', !on);
  });
}

const currentStreak = () => {
  const e = ctx.state.essay;
  return (e.lastDay === todayKey() || e.lastDay === yesterdayKey()) ? e.streak : 0;
};

let chRatio = 0;
function monoRatio() {
  if (chRatio) return chRatio;
  const probe = document.createElement('span');
  probe.className = 'mono-probe';
  probe.textContent = '0'.repeat(100);
  document.body.appendChild(probe);
  chRatio = probe.getBoundingClientRect().width / 100 / 100; // width of one char per 1px of font-size
  probe.remove();
  return chRatio || 0.6;
}

/** Scale the monospace font so exactly CPL characters fit one row — identical line count on every screen. */
function fitMono(box) {
  const avail = box.clientWidth - GUTTER - SHEET_PAD * 2 - 2;
  const fs = Math.max(8, Math.min(17, Math.floor((avail / (CPL * monoRatio())) * 10) / 10));
  const lh = Math.round(fs * 1.72);
  box.style.setProperty('--fs', `${fs}px`);
  box.style.setProperty('--lh', `${lh}px`);
  return lh;
}

// ---------------------------------------------------------------- editor
function showEditor(text = '') {
  const card = el('article', 'card glass essay', `
    ${topBar('Cards', 'Essay Practice')}
    <div class="card-body essay-body">
      <div class="essay-head">
        <p class="eyebrow">Essay topic</p>
        <h1 class="essay-title">${escapeHTML(prompt.topic)}</h1>
        <p class="instr">${escapeHTML(prompt.instructions)}</p>
      </div>

      <div class="sources">
        ${prompt.texts.map((t, i) => `
          <details class="source" ${text.trim() ? '' : 'open'}>
            <summary><span class="chip ghost">Text ${i + 1}</span><b>${escapeHTML(t.title)}</b></summary>
            <p>${escapeHTML(t.body)}</p>
          </details>`).join('')}
      </div>

      <div class="essay-bar">
        <div class="progress essay-progress" role="progressbar" aria-label="Progress to the 15-line minimum" aria-valuemin="0" aria-valuemax="${MIN_LINES}">
          <div class="progress-fill"></div>
        </div>
        <div class="counters">
          <span class="ctr"><b data-c="lines">0</b><small>/ ${MIN_LINES}–${MAX_LINES} lines</small></span>
          <span class="ctr"><b data-c="words">0</b><small>words</small></span>
          <span class="ctr"><b data-c="chars">0</b><small>characters</small></span>
        </div>
        <p class="status" data-c="status" aria-live="polite"></p>
      </div>

      <div class="sheet">
        <div class="gutter" aria-hidden="true"></div>
        <textarea class="sheet-ta" spellcheck="true" autocapitalize="sentences" aria-label="Your essay"
          placeholder="Start your essay here…"></textarea>
        <div class="sheet-mark m-min"></div>
        <div class="sheet-mark m-max"></div>
      </div>
      <div class="essay-err" role="alert"><p class="err-msg"></p><p class="err-words"></p></div>

      <div class="actions">
        <button class="btn btn-primary" type="button" data-act="submit">Check my essay</button>
        <button class="btn" type="button" data-act="history">History (${essayStore.list().length})</button>
      </div>
      <p class="tiny">1 line = up to ${CPL} characters, like a paper sheet. Dashed rule = minimum (${MIN_LINES}), solid rule = maximum (${MAX_LINES}). Blank lines don't count. Your draft saves automatically on this device.</p>
    </div>`);

  const ta = $('.sheet-ta', card);
  const sheet = $('.sheet', card);
  const gutter = $('.gutter', card);
  const bar = $('.essay-bar', card);
  const fill = $('.progress-fill', card);
  const errBox = $('.essay-err', card);
  const C = Object.fromEntries($$('[data-c]', card).map((n) => [n.dataset.c, n]));
  ta.value = text;

  let lh = 24;
  let prev = null;        // previous counted lines (null = first render, no sounds)
  let prevPT = false;
  let draftTimer = 0;
  let raf = 0;

  const showError = (msg, words = []) => {
    $('.err-msg', errBox).textContent = msg;
    $('.err-words', errBox).textContent = words.length ? `Found: ${words.map((w) => `“${w}”`).join(', ')}` : '';
    errBox.classList.toggle('on', !!msg);
  };
  const shakeIt = (node) => { node.classList.remove('shake'); void node.offsetWidth; node.classList.add('shake'); };

  function render() {
    raf = 0;
    const st = lineStats(ta.value);
    const n = st.counted;
    const pt = findEssayPortuguese(ta.value);

    // counters
    C.lines.textContent = n;
    C.words.textContent = st.words;
    C.chars.textContent = st.chars;
    const level = !ta.value.trim() ? 'empty' : pt.length ? 'pt' : n < MIN_LINES ? 'short' : n > MAX_LINES ? 'over' : 'ok';
    C.status.textContent = {
      empty: `Start writing — aim for ${MIN_LINES} to ${MAX_LINES} lines.`,
      pt: ESSAY_PT_MESSAGE,
      short: `${MIN_LINES - n} more line${MIN_LINES - n === 1 ? '' : 's'} to reach the minimum.`,
      over: `${n - MAX_LINES} line${n - MAX_LINES === 1 ? '' : 's'} over the limit — cut some text.`,
      ok: `Ready — ${n} lines, within ${MIN_LINES}–${MAX_LINES}. ✓`
    }[level];
    bar.dataset.level = level;
    fill.style.width = `${Math.min(n / MIN_LINES, 1) * 100}%`;
    $('.essay-progress', card).setAttribute('aria-valuenow', Math.min(n, MIN_LINES));

    // gutter numbers: counted numbers for written rows, faint upcoming numbers below
    const totalRows = Math.max(MAX_LINES, st.rows.length + 1);
    let next = n;
    const nums = [];
    for (let i = 0; i < totalRows; i++) {
      const mk = (k) => (k === MIN_LINES || k === MAX_LINES ? ' mk' : '');
      if (i < st.rows.length) nums.push(st.numbers[i] ? `<span class="${st.numbers[i] > MAX_LINES ? 'over' : ''}${mk(st.numbers[i])}">${st.numbers[i]}</span>` : '<span>·</span>');
      else { ++next; nums.push(`<span class="ghost${mk(next)}">${next}</span>`); }
    }
    gutter.innerHTML = nums.join('');
    sheet.style.setProperty('--rows', totalRows);

    // min / max markers sit under the row where counted line 15 / 30 lands (or will land)
    const rowOfLine = (k) => {
      const idx = st.numbers.indexOf(k);
      return idx >= 0 ? idx : st.rows.length + (k - n) - 1;
    };
    sheet.style.setProperty('--row-min', rowOfLine(MIN_LINES) + 1);
    sheet.style.setProperty('--row-max', rowOfLine(MAX_LINES) + 1);

    // feedback: sounds on transitions only
    if (prev !== null) {
      if (n > prev && n <= MAX_LINES) sfx.tick();
      if (prev < MIN_LINES && n >= MIN_LINES && n <= MAX_LINES) { sfx.chime(6); bar.classList.remove('pulse'); void bar.offsetWidth; bar.classList.add('pulse'); }
      if (prev <= MAX_LINES && n > MAX_LINES) sfx.buzz();
    }
    if (pt.length && !prevPT) { sfx.buzz(); shakeIt(sheet); }
    if (pt.length) showError(ESSAY_PT_MESSAGE, pt);
    else if (prevPT) showError('');
    prev = n;
    prevPT = pt.length > 0;

    // keep the caret visible while the sheet grows
    if (document.activeElement === ta && ta.selectionEnd === ta.value.length) {
      const r = ta.getBoundingClientRect();
      const cr = card.getBoundingClientRect();
      if (r.bottom - lh * (totalRows - st.rows.length) > cr.bottom - 40) {
        card.scrollTop += (r.bottom - lh * (totalRows - st.rows.length)) - (cr.bottom - 40);
      }
    }
  }

  const schedule = () => { if (!raf) raf = requestAnimationFrame(render); };
  ta.addEventListener('input', () => {
    schedule();
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => essayStore.setDraft(ta.value), 400);
    if (errBox.classList.contains('on') && !prevPT) showError('');
  });

  refit = () => { lh = fitMono(sheet); schedule(); };

  $('[data-act="submit"]', card).addEventListener('click', () => {
    const v = validateForSubmit(ta.value);
    if (!v.ok) {
      showError(v.error, v.portuguese || []);
      shakeIt(sheet); sfx.buzz();
      navigator.vibrate?.(40);
      return;
    }
    essayStore.setDraft(ta.value);
    sfx.click();
    showFeedback(ta.value, evaluate(ta.value, prompt), { mode: 'new' });
  });
  $('[data-act="history"]', card).addEventListener('click', () => { sfx.click(); essayStore.setDraft(ta.value); showHistory(); });
  bindTop(card, () => { essayStore.setDraft(ta.value); refit = null; ctx.onExit(); });

  ctx.mount(card);
  refit();
  render();
  prev = lineStats(ta.value).counted; // no sound burst for the restored draft
}

// ---------------------------------------------------------------- feedback
function annotate(text, rows, numbers, issues, kwRanges) {
  // non-overlapping ranges, issues win over keyword marks
  const ranges = [
    ...issues.map((i, k) => ({ start: i.start, end: i.end, cls: 'iss', title: i.msg, n: k + 1, pri: 0 })),
    ...kwRanges.map((r) => ({ ...r, cls: 'kw', pri: 1 }))
  ].filter((r) => r.end > r.start).sort((a, b) => a.start - b.start || a.pri - b.pri);
  const flat = [];
  for (const r of ranges) if (!flat.length || r.start >= flat[flat.length - 1].end) flat.push(r);

  return rows.map((row, i) => {
    let html = '';
    let pos = row.start;
    for (const r of flat) {
      if (r.end <= row.start || r.start >= row.end) continue;
      const a = Math.max(r.start, row.start);
      const b = Math.min(r.end, row.end);
      if (a > pos) html += escapeHTML(text.slice(pos, a));
      const sup = r.cls === 'iss' && a === r.start ? `<sup>${r.n}</sup>` : '';
      html += `<mark class="${r.cls}" title="${escapeHTML(r.title || '')}">${escapeHTML(text.slice(a, b))}</mark>${sup}`;
      pos = b;
    }
    if (row.end > pos) html += escapeHTML(text.slice(pos, row.end));
    return `<div class="arow"><span class="ln">${numbers[i] || ''}</span><span class="atext">${html || ' '}</span></div>`;
  }).join('');
}

function sectionBar(label, s, max) {
  return `<div class="sbar"><span>${label}</span><i style="--p:${s / max}"></i><b>${s}/${max}</b></div>`;
}

/**
 * mode 'new'  → checklist is interactive, can save or revise.
 * mode 'view' → a saved essay from history (read-only checklist).
 */
function showFeedback(text, r, { mode, entry }) {
  const allIssues = [...r.mechanics.issues, ...r.grammar.areas.flatMap((a) => a.issues)].sort((a, b) => a.start - b.start);
  const numberOf = new Map(allIssues.map((i, k) => [i, k + 1]));
  const checks = entry ? entry.checklist : CHECKLIST.map(() => false);
  const when = entry ? new Date(entry.createdAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) : '';

  const card = el('article', 'card glass essay feedback-card', `
    ${topBar(mode === 'new' ? 'Edit essay' : 'History', mode === 'new' ? 'Essay Feedback' : 'Saved Essay')}
    <div class="card-body essay-body">
      <div class="score-hero">
        <div class="score-ring" style="--p:${r.score / 100}"><b>${r.score}</b><small>/100</small></div>
        <div>
          <p class="eyebrow">${mode === 'new' ? 'Offline review' : escapeHTML(when)}</p>
          <h1 class="essay-title">${r.label}</h1>
          <p class="muted">${r.stats.lines} lines · ${r.stats.words} words · ${r.stats.sentences} sentences · ${r.structure.paragraphs.length} paragraph${r.structure.paragraphs.length === 1 ? '' : 's'}</p>
        </div>
      </div>
      <div class="sbars">
        ${sectionBar('Structure', r.structure.score, 25)}
        ${sectionBar('Topic', r.alignment.score, 25)}
        ${sectionBar('Mechanics', r.mechanics.score, 25)}
        ${sectionBar('Grammar', r.grammar.score, 25)}
      </div>
      <p class="tiny">This is an offline estimate based on simple rules. Use it as a guide for your own review, not as a final grade.</p>

      <section class="panel">
        <div class="panel-head"><h3>1 · Structure &amp; Length</h3><span class="pill">${r.stats.inRange ? '✓' : '✕'} ${r.stats.lines} lines</span></div>
        <p class="muted">Line count ${r.stats.inRange ? 'is within' : 'is outside'} the ${MIN_LINES}–${MAX_LINES} line range.</p>
        <ol class="paras">
          ${r.structure.paragraphs.map((p) => `<li><b>¶${p.index}</b><span>${p.lines} line${p.lines === 1 ? '' : 's'} · ${p.words} words</span><em>${escapeHTML(p.preview)}${p.preview.length >= 60 ? '…' : ''}</em></li>`).join('')}
        </ol>
        <ul class="notes">${r.structure.notes.map((n) => `<li>${escapeHTML(n)}</li>`).join('')}</ul>
        ${r.structure.connectors.length ? `<p class="tiny">Connectors used: ${r.structure.connectors.map(escapeHTML).join(', ')}</p>` : ''}
      </section>

      <section class="panel">
        <div class="panel-head"><h3>2 · Topic &amp; Source Alignment</h3><span class="pill">${r.alignment.used}/${r.alignment.total}</span></div>
        <p class="muted">Key words from the topic, Text 1 and Text 2. <b class="hl">Highlighted</b> = you used it.</p>
        <div class="kw-chips">
          ${r.alignment.keywords.map((k) => `<span class="kw-chip ${k.used ? 'used' : ''}" title="From: ${k.sources.join(', ')}">${escapeHTML(k.word)}<small>${k.sources.map((s) => s.replace('Text ', 'T')).join('·')}</small></span>`).join('')}
        </div>
        <ul class="notes">${r.alignment.notes.map((n) => `<li>${escapeHTML(n)}</li>`).join('')}</ul>
        ${r.alignment.suggestions.length ? `<p class="tiny">Ideas to add: ${r.alignment.suggestions.map(escapeHTML).join(', ')}</p>` : ''}
      </section>

      <section class="panel">
        <div class="panel-head"><h3>3 · Grammar &amp; Mechanics</h3><span class="pill">${allIssues.length} flag${allIssues.length === 1 ? '' : 's'}</span></div>
        <h4 class="sub">Mechanics</h4>
        ${r.mechanics.issues.length ? issueListNumbered(r.mechanics.issues, numberOf) : '<p class="ok-line">✓ No mechanics problems found: capital “I”, spacing and end punctuation look fine.</p>'}
        <h4 class="sub">Grammar focus</h4>
        <div class="areas">
          ${r.grammar.areas.map((a) => `
            <div class="area ${a.issues.length ? 'flagged' : a.good ? 'good' : ''}">
              <div class="area-head"><b>${a.title}</b><span>${a.good ? `✓ ${a.good} use${a.good === 1 ? '' : 's'}` : 'not used'}${a.issues.length ? ` · ${a.issues.length} to check` : ''}</span></div>
              <p class="tiny">${escapeHTML(a.hint)}</p>
              ${a.issues.length ? issueListNumbered(a.issues, numberOf) : ''}
            </div>`).join('')}
        </div>
        ${r.grammar.tips.length ? `<ul class="notes tips">${r.grammar.tips.map((t) => `<li>${escapeHTML(t)}</li>`).join('')}</ul>` : ''}
      </section>

      <section class="panel">
        <div class="panel-head"><h3>Your essay, annotated</h3></div>
        <p class="legend"><mark class="iss">flagged</mark> <mark class="kw">topic word</mark></p>
        <div class="annot">${annotate(text, r.rows, r.numbers, allIssues, r.alignment.ranges)}</div>
      </section>

      <section class="panel checklist">
        <div class="panel-head"><h3>4 · Self-Correction Checklist</h3><span class="pill" data-c="chk">0/${CHECKLIST.length}</span></div>
        <p class="muted">${mode === 'new' ? 'Review your essay with these questions. Revise if needed, then tick each one to save.' : 'Your review when you saved this essay.'}</p>
        <ul class="goals check">
          ${CHECKLIST.map((q, i) => `<li><label><input type="checkbox" data-i="${i}" ${checks[i] ? 'checked' : ''} ${mode === 'view' ? 'disabled' : ''}><i aria-hidden="true"></i><span>${q}</span></label></li>`).join('')}
        </ul>
      </section>

      <div class="actions">
        ${mode === 'new' ? `
          <button class="btn btn-primary" type="button" data-act="save"></button>
          <button class="btn" type="button" data-act="revise">Revise essay</button>` : `
          <button class="btn btn-primary" type="button" data-act="load">Open as new draft</button>
          <button class="btn" type="button" data-act="delete">Delete this essay</button>`}
      </div>
    </div>`);

  const boxes = $$('input[type="checkbox"]', card);
  const chk = $('[data-c="chk"]', card);
  const saveBtn = $('[data-act="save"]', card);
  const sync = () => {
    const n = boxes.filter((b) => b.checked).length;
    chk.textContent = `${n}/${CHECKLIST.length}`;
    $$('.check li', card).forEach((li, i) => li.classList.toggle('done', boxes[i].checked));
    if (saveBtn) {
      const ready = n === CHECKLIST.length;
      saveBtn.setAttribute('aria-disabled', String(!ready));
      saveBtn.textContent = ready ? 'Save to history & claim XP' : `Tick the checklist to save (${n}/${CHECKLIST.length})`;
    }
  };
  boxes.forEach((b) => b.addEventListener('change', () => { sfx.click(); sync(); }));
  sync();

  if (mode === 'new') {
    saveBtn.addEventListener('click', () => {
      if (saveBtn.getAttribute('aria-disabled') === 'true') {
        const p = $('.checklist', card);
        p.classList.remove('shake'); void p.offsetWidth; p.classList.add('shake');
        p.scrollIntoView({ block: 'center', behavior: 'smooth' });
        sfx.buzz();
        return;
      }
      saveEssay(text, r, boxes.map((b) => b.checked));
    });
    $('[data-act="revise"]', card).addEventListener('click', () => { sfx.click(); showEditor(text); });
    bindTop(card, () => showEditor(text));
  } else {
    $('[data-act="load"]', card).addEventListener('click', () => {
      const cur = essayStore.getDraft();
      if (cur.trim() && cur !== text && !confirm('Replace your current draft with this essay?')) return;
      essayStore.setDraft(text); sfx.click(); showEditor(text);
    });
    $('[data-act="delete"]', card).addEventListener('click', () => {
      if (!confirm('Delete this essay from your history?')) return;
      essayStore.remove(entry.id); sfx.thud(); showHistory();
    });
    bindTop(card, showHistory);
  }

  ctx.mount(card);
  const annot = $('.annot', card);
  refit = () => fitMono(annot);
  refit();
}

function issueListNumbered(list, numberOf) {
  return `<ul class="issues">${list.map((i) => `
    <li><span class="inum">${numberOf.get(i) || ''}</span><span class="ln-tag">Line ${i.line}</span><span class="snip">“${escapeHTML(i.snippet.trim() || '␣␣')}”</span><span class="imsg">${escapeHTML(i.msg)}</span></li>`).join('')}</ul>`;
}

// ---------------------------------------------------------------- save + reward
function saveEssay(text, r, checklist) {
  const e = ctx.state.essay;
  const t = todayKey();
  let streakUp = false;
  if (e.lastDay !== t) {
    e.streak = e.lastDay === yesterdayKey() ? e.streak + 1 : 1;
    e.lastDay = t;
    streakUp = true;
  }
  const xp = 50 + r.stats.lines * 2 + r.alignment.used * 3 + (r.score >= 85 ? 30 : r.score >= 70 ? 15 : 0) + (streakUp ? 20 : 0);
  const entry = {
    id: `e${Date.now().toString(36)}`,
    promptId: prompt.id,
    topic: prompt.topic,
    text,
    createdAt: Date.now(),
    lines: r.stats.lines, words: r.stats.words, chars: r.stats.chars,
    paragraphs: r.structure.paragraphs.length,
    score: r.score, label: r.label,
    sections: { structure: r.structure.score, alignment: r.alignment.score, mechanics: r.mechanics.score, grammar: r.grammar.score },
    usedKeywords: r.alignment.keywords.filter((k) => k.used).map((k) => k.word),
    flags: r.mechanics.issues.length + r.grammar.areas.reduce((s, a) => s + a.issues.length, 0),
    checklist,
    xp
  };
  if (!essayStore.add(entry)) {
    alert('Could not save: this device’s storage is full. Delete some old essays from History and try again.');
    return;
  }
  e.xp += xp;
  e.count += 1;
  ctx.saveState();
  essayStore.setDraft('');
  showReward(entry, streakUp);
}

function showReward(entry, streakUp) {
  const e = ctx.state.essay;
  const card = el('article', 'card glass essay reward', `
    <div class="card-body">
      <div class="reward-orb" aria-hidden="true"></div>
      <p class="eyebrow">Essay saved</p>
      <h1 class="reward-xp">+${entry.xp} XP</h1>
      <p class="muted">A valid ${entry.lines}-line essay. Score ${entry.score}/100 — ${escapeHTML(entry.label)}.</p>
      <div class="stats">
        <div class="stat"><b>${e.xp}</b><span>Total XP</span></div>
        <div class="stat"><b>${e.streak}d</b><span>${streakUp ? 'Streak ↑' : 'Essay streak'}</span></div>
        <div class="stat"><b>${e.count}</b><span>Essays</span></div>
        <div class="stat"><b>${entry.usedKeywords.length}</b><span>Topic words</span></div>
      </div>
      <div class="actions">
        <button class="btn btn-primary" type="button" data-act="new">Write another essay</button>
        <button class="btn" type="button" data-act="history">View history</button>
        <button class="btn" type="button" data-act="cards">Back to cards</button>
      </div>
    </div>`);
  card.addEventListener('click', (ev) => {
    const act = ev.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    sfx.click();
    if (act === 'new') showEditor('');
    if (act === 'history') showHistory();
    if (act === 'cards') { refit = null; ctx.onExit(); }
  });
  refit = null;
  ctx.mount(card);
  setTimeout(() => sfx.unlock(), 500);
}

// ---------------------------------------------------------------- history
function showHistory() {
  const list = essayStore.list();
  const card = el('article', 'card glass essay', `
    ${topBar('Editor', 'Essay History')}
    <div class="card-body essay-body">
      <div class="essay-head">
        <p class="eyebrow">Saved on this device · works offline</p>
        <h1 class="essay-title">Your essays</h1>
      </div>
      ${list.length ? `<ul class="hist">${list.map((e) => `
        <li><button class="btn hist-item" type="button" data-id="${escapeHTML(e.id)}">
          <span class="h-score">${e.score}</span>
          <span class="h-main">
            <b>${escapeHTML(e.topic)}</b>
            <small>${new Date(e.createdAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })} · ${e.lines} lines · ${e.words} words · +${e.xp} XP</small>
            <em>${escapeHTML(e.text.trim().slice(0, 90))}…</em>
          </span>
        </button></li>`).join('')}</ul>`
        : '<p class="muted">No essays yet. Finish one and save it — it will appear here, even offline.</p>'}
    </div>`);
  $$('.hist-item', card).forEach((b) => b.addEventListener('click', () => {
    const entry = essayStore.get(b.dataset.id);
    if (!entry) return;
    sfx.click();
    const r = evaluate(entry.text, prompt);
    r.score = entry.score; // show the score as it was saved
    r.label = entry.label;
    showFeedback(entry.text, r, { mode: 'view', entry });
  }));
  bindTop(card, () => showEditor(essayStore.getDraft()));
  refit = null;
  ctx.mount(card);
}
