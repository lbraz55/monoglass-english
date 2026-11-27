# Monoglass — English Grammar Feed

Offline-first PWA for practising English grammar and vocabulary. It uses plain HTML, CSS and JavaScript ES modules. There is no build step and nothing to install.

## Run

Service workers and ES modules need `http://`. Opening the file with `file://` won't work.

```bash
cd ~/Projetos/monoglass-english
python3 -m http.server 8080
# open http://localhost:8080  → browser menu → "Install app"
```

The first visit caches every file. After that the app works fully offline.

## Structure

| File | Role |
|---|---|
| `index.html` | Shell: ambient light, HUD (liquid progress, combo, score), stage |
| `css/styles.css` | Monochrome liquid-glass design, card transitions, animations |
| `js/app.js` | Onboarding, the 25-card flow, anti-speed-tap gate, feedback, recap, swipe/keys |
| `js/session.js` | Loads the bank and builds the 5 MC → 10 T/F → 10 Justify session; ranks |
| `js/validator.js` | Justify grading: Portuguese filter, concept groups plus synonym clusters, lenient acceptance, tips |
| `js/text-norm.js` | Text normalization: contractions, 3rd → third, plurals and verb endings, typo tolerance, token positions |
| `js/audio.js` | Web Audio synth: click, tick, chime (pitch rises with the combo), thud, buzz, fanfare |
| `js/storage.js` | localStorage (name, stats, ranks, daily routine, seen counts) |
| `data/questions.json` | 131 questions (33 MC, 58 T/F, 40 Justify) across 6 topics, plus 6 reading passages |
| `js/essay.js` | Essay Practice UI: editor, feedback card, checklist, XP reward, history |
| `js/essay-engine.js` | Offline essay engine: line wrapping, validation, keyword extraction, grammar heuristics, scoring |
| `data/essay.json` | Essay prompt: topic, instructions, Text 1 and Text 2 |
| `js/focus-audio.js` | Focus soundscape engine: brown noise, 14 Hz binaural pulse, sub-bass pulse, ducking, fades |
| `js/focus-ui.js` | Focus Audio pill and panel (mute, volume capped at 60%, ambient pulse toggle) |
| `sw.js` | Cache-first service worker |

## Adding questions

Edit `data/questions.json`. Each Justify item has `keywords`: a list of **concept groups**, and each group lists synonyms.
An answer passes when the verdict (Correct/Incorrect) is right **and** at least half of the groups (rounded up) match.
Phrases of 3 characters or fewer (`at`, `has`, `-es`) must match a whole word. Longer phrases also match as a prefix (`irregular` → `irregularly`).

Justify items can set `minWords` (default 4).

**How Justify is graded.** Answers are normalized first:
- Contractions are expanded both ways: don't = do not, it's = it is, dont = do not.
- "3rd" becomes "third", and hyphens are split.
- Plurals and verb endings are stemmed (verbs = verb, prepositions = preposition).
- One typo is tolerated in longer words (irregualr).

Each concept group is also expanded with synonym clusters. For example, "base" also accepts "infinitive", "no s" and "without s"; "before" also accepts "in front of" and "comes first".

An answer is **accepted** when four things hold:
1. It's in English.
2. The Correct/Incorrect verdict is right.
3. It has at least `minWords` words.
4. It names at least **one** core concept, or at least **two** terms from that grammar area.

Verdict phrases like "it is wrong" are ignored, so they can't count as concepts. Concepts you didn't mention come back as a friendly tip.

### Reading passages

`passages` holds short texts (60–120 words). A question links to one with `passageId`, and its `grammar` field names the grammar area used for grading. Every session includes 4 reading cards: 1 MC, 2 T/F and 1 Justify. Reading cards come first within each format, and a session is still 25 cards. On a passage's first appearance the read delay scales with its length (up to 8 s).

### I DON'T KNOW

Every card has an **I don't know** button (shortcut `?`). It reveals the answer or the model explanation and adds the question to Review Mistakes. It resets the streak gently: no thud, no shake. The loader also accepts snake_case names: `multiple_choice`, `true_or_false`, `prompt_en`, `model_explanation_en` and `min_words`.

### How a session is picked

Every session is exactly 25 cards: 5 MC, 10 T/F and 10 Justify, sampled from the whole bank.

- **Priority:** a question never seen ranks highest, then questions not seen for longer. A question you missed and haven't cleared yet gets a bonus large enough to come back in the next session (about 97% of the time in tests).
- **Topic mix:** each topic is capped so a session still mixes subjects.
- **Stored history:** `lastSeen`, `missed` and `sessionNo` live in `monoglass.v1`.

### Review Mistakes and the retry loop

The session summary lists every miss: wrong MC and T/F answers, plus Justify answers with a wrong verdict or too few key concepts. Each entry shows your answer, the correct answer and the explanation.

**Practice Missed Questions Now** replays only those questions. A wrong answer sends the card to the back of the queue, and the loop ends when every one is cleared. A 25/25 session shows the **Flawless Session** badge instead.

**After any change, bump `CACHE` in `sw.js`** (e.g. `monoglass-v2`). Otherwise installed copies keep serving the old files.

## Essay Practice

Open it with the pen button in the top bar, or from the end-of-session recap.

- **Line rules:** 15–30 lines. The editor is a paper sheet with exactly 48 monospace characters per line. The font scales to fit the screen, so the line count is the same on a phone and on a desktop. Blank lines don't count. Submission is also blocked if the average is under 4 words per line, to stop one-word-per-line padding.
- **Feedback (offline):** structure and paragraphs, topic words used from Text 1, Text 2 and the topic, mechanics checks (lowercase "i", double spaces, punctuation, capitals), and grammar focus checks (he/she/it -s, Simple Past, adverbs of frequency, in/on/at). You get a 0–100 estimate and an annotated copy of your essay.
- **Saving:** tick the 5-item self-review checklist to save. Saving gives XP and updates your daily essay streak. Essays are stored in localStorage (`monoglass.essays.v1`). The draft autosaves (`monoglass.essayDraft.v1`).
- **New topic:** edit `data/essay.json` (`topic`, `instructions`, `texts`). The topic keywords are extracted automatically.

## Focus Audio

The equalizer pill in the top bar is visible during quiz sessions. All audio is synthesized live with the Web Audio API; there are no audio files.

- **Sound:** brown noise low-passed at 280 Hz, a binaural beat (200 Hz left, 214 Hz right, giving a 14 Hz beta difference; use headphones), and an optional soft 55 Hz pulse that breathes every 8 s.
- **Volume:** defaults to 35%. The slider and the engine both cap it at 60%. All gain changes use `setTargetAtTime`, so there are no clicks.
- **Behaviour:**
  - It starts on your first tap or key press, as browsers require.
  - It is one long-lived graph that keeps playing across question changes.
  - It ducks briefly only for answer feedback sounds (chime, thud, fanfare), never for UI clicks.
  - It fades out on the recap screen, in Essay mode, when muted, or when you switch tabs, and fades back in when you return.
- **Saved settings:** mute, volume and pulse are saved in `localStorage` (`focus` inside `monoglass.v1`).

## Controls

- Multiple choice: `A`–`D` or `1`–`4`. True/False: `T` / `F`.
- Next card: `Enter`, `Space`, `↓`, swipe up, or keep scrolling past the end of the card.
- Justify: `Ctrl+Enter` submits.
