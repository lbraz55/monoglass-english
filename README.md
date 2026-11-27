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
| `js/validator.js` | Justify checks: Portuguese filter, 5-word minimum, keyword groups, highlighting |
| `js/audio.js` | Web Audio synth: click, tick, chime (pitch rises with the combo), thud, buzz, fanfare |
| `js/storage.js` | localStorage (name, stats, ranks, daily routine, seen counts) |
| `data/questions.json` | 82 questions: 22 MC, 36 T/F, 24 Justify across 6 topics |
| `js/essay.js` | Essay Practice UI: editor, feedback card, checklist, XP reward, history |
| `js/essay-engine.js` | Offline essay engine: line wrapping, validation, keyword extraction, grammar heuristics, scoring |
| `data/essay.json` | Essay prompt: topic, instructions, Text 1 and Text 2 |
| `sw.js` | Cache-first service worker |

## Adding questions

Edit `data/questions.json`. Each Justify item has `keywords`: a list of **concept groups**, and each group lists synonyms.
An answer passes when the verdict (Correct/Incorrect) is right **and** at least half of the groups (rounded up) match.
Phrases of 3 characters or fewer (`at`, `has`, `-es`) must match a whole word. Longer phrases also match as a prefix (`irregular` → `irregularly`).

**After any change, bump `CACHE` in `sw.js`** (e.g. `monoglass-v2`). Otherwise installed copies keep serving the old files.

## Essay Practice

Open it with the pen button in the top bar, or from the end-of-session recap.

- **Line rules:** 15–30 lines. The editor is a paper sheet with exactly 48 monospace characters per line. The font scales to fit the screen, so the line count is the same on a phone and on a desktop. Blank lines don't count. Submission is also blocked if the average is under 4 words per line, to stop one-word-per-line padding.
- **Feedback (offline):** structure and paragraphs, topic words used from Text 1, Text 2 and the topic, mechanics checks (lowercase "i", double spaces, punctuation, capitals), and grammar focus checks (he/she/it -s, Simple Past, adverbs of frequency, in/on/at). You get a 0–100 estimate and an annotated copy of your essay.
- **Saving:** tick the 5-item self-review checklist to save. Saving gives XP and updates your daily essay streak. Essays are stored in localStorage (`monoglass.essays.v1`). The draft autosaves (`monoglass.essayDraft.v1`).
- **New topic:** edit `data/essay.json` (`topic`, `instructions`, `texts`). The topic keywords are extracted automatically.

## Controls

- Multiple choice: `A`–`D` or `1`–`4`. True/False: `T` / `F`.
- Next card: `Enter`, `Space`, `↓`, swipe up, or keep scrolling past the end of the card.
- Justify: `Ctrl+Enter` submits.
