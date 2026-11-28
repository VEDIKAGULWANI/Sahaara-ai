# Project Brief v3: Sahaara AI — Voice-First ANC Visit Copilot for ASHA Workers

Build a complete, working, voice-first web prototype for the Scaler × Wispr Flow "India Runs on Voice" hackathon (Round 2, theme: Healthcare Access). Follow every constraint below. Where versions conflict, v3 wins. Brand name everywhere: **Sahaara AI** (double "aa").

**Priority tags:** every feature is P0 (must ship), P1 (ship if P0 is done and tested) or P2 (only if time remains). Never start P1 work while any P0 item is broken.

---

## 0a. What changed in v3

1. **Conversation Visit Mode (P0).** The app listens to the ASHA–family conversation (not only ASHA dictation) and pairs questions with answers: *"Chakkar aa rahe hain kya?" → "Haan didi"* = dizziness. See §5.1.
2. **Verbal consent step (P0)** at the start of each visit.
3. **Confidence-based re-ask (P0):** a number heard with STT confidence < 0.75 is confirmed aloud before it is used.
4. **Editable confirm card + automatic follow-up date (P0).**
5. **Morning Priority Queue with voice query (P1),** print register (P1), "Ask Didi" chip (P2). See §17–19.
6. **Pluggable ASR provider:** Web Speech now; Gnani.ai is a documented stub for production.

## 0b. What changed from v1

1. **Parser is Devanagari-first.** Chrome's `hi-IN` / `mr-IN` recognition returns Devanagari script (`सुनीता पाटिल आठवां महीना बीपी 150 बाय 95`), not romanized Hinglish. v1's parser would have missed most real speech. A normalization layer now runs before extraction.
2. **Risk tiers corrected and extended.** Added an EMERGENCY tier (severe BP, bleeding, convulsions), more danger signs, gestation-aware labels, and an explainable "why" trace for each tier.
3. **Explicit state machine** with plausibility checks, a confirm/correct turn, and a retry limit before falling back to manual entry.
4. **The LLM never decides risk.** Optional Gemini only improves extraction; the deterministic rule engine always produces the triage result.
5. **Real-world speech constraints handled:** browser support detection, missing Marathi TTS voice, async voice loading, typed-input fallback.
6. **Parser test suite** (Vitest, 25+ transcripts) runs during the Docker build, so accuracy is provable and adds real original code.

---

## 1. Non-negotiable hackathon constraints

| # | Rule | Acceptance check |
|---|------|------------------|
| 1 | Theme: Healthcare Access (India) | — |
| 2 | ONE core flow, completed by speaking | Full visit logged with zero taps after the mic tap (except confirm) |
| 3 | Zero API keys | Fresh clone → `docker compose up --build` → full flow works with no `.env` |
| 4 | Optional BYOK Gemini | Empty key shows badge: `API key not set — using Built-in Clinical NLP Engine` |
| 5 | One-command Docker | `docker compose up --build` serves on `http://localhost:3000` |
| 6 | 350+ lines original logic | Parser, normalizer, risk engine, state machine, referral formatter, tests |
| 7 | Public GitHub ready | README with Docker + local commands, demo script, architecture diagram |

---

## 2. Target user and core flow

**User:** ASHA worker on an Antenatal Care (ANC) home visit, low-to-mid-range Android phone, Chrome, patchy connectivity, often more comfortable speaking than typing.

**Core flow (one screen, mobile-first) — this is the ONE flow judges must see working:**

```
[P1] Morning queue (Red/Yellow/Green cards) → open a patient (tap or voice query)
[P0] Select language → "Start Visit" → app speaks consent line → hears "haan/ho"
   → Continuous listening: live transcript, fields fill in real time
   → "End Visit" (button or saying "visit khatam")
   → Missing / implausible / low-confidence vital? → spoken question → listen → merge
        (max 2 tries per field → manual field)
   → ~10-second spoken summary + editable confirm card
   → "Yes, Save" → risk triage + "why" chips
   → Spoken result + next step + next follow-up date
   → Referral slip (copy / WhatsApp share) + saved to Today's Visit Log
```

If no patient is opened from the queue, a visit can still start directly (new patient).

---

## 3. Voice layer (`src/hooks/useSpeech.js`)

### 3.0 ASR provider interface (`src/asr/`)
- `asr/index.js` exports `createAsr(providerName)`; every provider exposes `start()`, `stop()`, `onInterim(cb)`, `onFinal(cb({ text, confidence }))`, `onError(cb)`.
- `asr/webSpeech.js` — the real, zero-key implementation (below).
- `asr/gnani.js` — stub that throws `"Not configured"` with a comment explaining the production plan (Gnani.ai for noisy rural audio, fallback to Web Speech).
- Rest of the app only talks to the interface, so swapping ASR is a one-file change.

### 3.1 Speech-to-text
- Use `window.SpeechRecognition || window.webkitSpeechRecognition`, `lang` = `hi-IN` or `mr-IN`, `interimResults: true`.
- **Visit mode:** `continuous: true`. Chrome stops after silence, so restart in `onend` while the state is still `VISIT_LISTENING`. Keep an append-only array of final segments `{ text, confidence, t }`.
- **Single-answer mode** (clarification questions, consent, morning query): `continuous: false`.
- Pass `confidence` through. If it is `0` or `undefined` (some devices), treat it as unknown and rely on plausibility checks only.
- Show live interim transcript under the mic so the ASHA sees she's being heard.
- **Capability detection on load.** If STT is unavailable (Firefox, Safari quirks, no mic permission), show a banner: `Voice input not supported in this browser — use samples or type below`. Never show a dead mic button.
- Handle `onerror` codes: `not-allowed` (permission prompt help), `no-speech` (ask again), `network` (STT needs internet — say so, offer typed input).
- Mic needs a secure context: `localhost` works; any deployed URL must be HTTPS.

### 3.2 Text-to-speech
- `speechSynthesis.getVoices()` loads asynchronously — wait for the `voiceschanged` event.
- Voice selection order: exact `lang` match → same language prefix → `hi-IN` voice (for Marathi when no `mr-IN` voice exists) → text-only mode with a visible notice.
- Cancel any ongoing speech before speaking, and start listening only after `onend` fires, so the app doesn't hear its own voice.
- Write the Marathi scripts in Devanagari so a Hindi voice can still read them aloud intelligibly.

### 3.3 Fallbacks (same pipeline, no special-casing)
- **Voice Sample chips** — each is a full multi-line **conversation** (ASHA + family lines), streamed segment by segment with ~400 ms gaps into the exact same pipeline as real speech, including TTS and state changes:
  1. Normal ANC visit (Hindi)
  2. High-risk pre-eclampsia (Hindi, Devanagari like real STT output)
  3. Incomplete — missing BP (after the spoken question, a "▶ Sample answer" chip appears to simulate turn 2)
  4. Marathi visit with anaemia (Marathi)
  5. Emergency — bleeding (Hinglish, romanized)
  - One sample segment carries `confidence: 0.6` on the BP line, to demo the low-confidence re-ask.
- **Typed input box** — collapsed by default, labelled "Type instead".

---

## 4. Normalization layer (`src/nlp/normalize.js`) — new

Runs before the parser. Converts mixed-script, mixed-format speech into one canonical form.

1. **Devanagari digits → ASCII:** `१५०/९५` → `150/95`.
2. **Number words → digits** (Hindi + Marathi, 0–200):
   - `एक सौ पचास` / `ek sau pachas` → 150; `पंचाण्णव` / `पचानवे` → 95; `साडे आठ` / `साढ़े आठ` → 8.5; `आठ पॉइंट पाच` → 8.5.
3. **Lowercase and strip punctuation** for the romanized parts.
4. **Lexicon mapping:** map synonyms and both scripts to canonical tokens: `बीपी|bp|ब्लड प्रेशर|रक्तदाब` → `BP`; `बाय|by|बटा|ओवर|/` → `BY`; `हीमोग्लोबिन|hb|खून|रक्त` → `HB`; `महीना|महिना|mahina|month` → `MONTH`.

Keep the lexicon in `src/nlp/lexicon.js` as plain data so it's easy to extend and to show in the README.

---

## 5. Medical entity parser (`src/nlp/medicalParser.js`)

Input: normalized text. Output:

```js
{
  patientName: "Sunita Patil" | null,
  gestationMonth: 8 | null,
  systolicBP: 150 | null, diastolicBP: 95 | null,
  hemoglobin: 8.5 | null,
  symptoms: ["edema", "dizziness"],
  negated: ["bleeding"],            // "khoon nahi aa raha"
  confidence: { bp: "high", month: "high", name: "medium" },
  spans: { bp: [34, 47], ... }      // char ranges, used to highlight the transcript
}
```

**Extraction rules:**
- **Name:** text before the first vital or month keyword, 1–3 tokens, title-cased. Also catch "patient ka naam X" / "नाव X". Optional (not critical).
- **Gestation month:** ordinals (`satva/सातवा/सातवां`, `aathva/आठवा/आठवां`, `nauva/नववा/नौवां`, and 1–6 equivalents) plus digits near `MONTH`. Also accept weeks (`32 hafte` → month 8) and store `gestationWeeks` when given.
- **BP:** `N BY N`, `N/N`, `upar ka N niche ka N`, `वरचा N खालचा N`, and a bare pair after `BP`.
- **Hb:** number near `HB`, with or without `gram`/`ग्राम`.
- **Symptoms** (both scripts, with variants):

| Tag | Hindi / Hinglish | Marathi |
|-----|------------------|---------|
| edema | sujan, सूजन, पैर सूजे | सूज, पायांना सूज |
| headache | sir dard, सिर दर्द, तेज सिरदर्द | डोकेदुखी, डोकं दुखतं |
| blurredVision | dhundhla dikhna, धुंधला | अंधुक दिसतं |
| dizziness | chakkar, चक्कर | चक्कर येते |
| bleeding | khoon aana, रक्तस्राव, bleeding | रक्तस्राव, अंगावरून जाणे |
| convulsions | jhatke, दौरे, mirgi jaisa | झटके, आकडी |
| reducedFetalMovement | bachcha kam hil raha | बाळाची हालचाल कमी |
| leakingFluid | paani girna | पाणी जाणे |
| severeAbdominalPain | pet mein tez dard | पोटात खूप दुखतं |
| fever | bukhar, बुखार | ताप |
| weakness | kamzori, कमजोरी | अशक्तपणा |
| breathlessness | saans phoolna | दम लागणे |

- **Negation:** a symptom followed within 3 tokens by `nahi/नहीं/नाही` goes into `negated`, not `symptoms`. Critical for "bleeding nahi hai".

### 5.1 Conversation Q&A pairing (`src/nlp/conversation.js`) — P0

Real visits are dialogues. Input: ordered final segments. Output: merged visit fields.

1. **Question detection:** a segment is a question if it contains a question marker — Hindi `kya / क्या / toh nahi / तो नहीं`, Marathi `का / आहे का / होतं का` — or ends with `?`.
2. **Answer detection:** the next segment within 10 s, if it starts with or is mostly an affirmation (`haan, ha, ji, हाँ, हां, हो, होय, hoy, ho`) or a denial (`nahi, nahin, नहीं, नाही, na`).
3. **Pairing rules:**
   - Symptom in question + affirmation → add to `symptoms`.
   - Symptom in question + denial → add to `negated`.
   - Question about a symptom, but the answer carries its own content (*"haan, kal se sir dard bhi hai"*) → apply the pair rule, **and** parse the answer normally.
   - Question with no clear answer → do not add the symptom; list it under `unanswered` (shown as a grey chip the ASHA can tap).
4. **Statements:** any non-question segment is parsed directly by `medicalParser` (e.g. family says *"pairon mein sujan hai"*).
5. **Vitals:** BP/Hb/month numbers are taken from whichever segment states them; the latest plausible value wins, and the earlier one is kept in `history` for the read-back.
6. Speaker labels are NOT required (no diarization); the rules above work on order alone.

Tests (`conversation.test.js`): at least 10 dialogues covering yes/no pairing, denial, answer-with-extra-content, unanswered question, Marathi `हो/नाही`, and a vital corrected later in the conversation.

---

## 6. Plausibility checks (`src/nlp/validate.js`) — new

Never triage on a likely mishearing. Out-of-range values are treated as missing and trigger a re-ask.

| Field | Valid range | Extra check |
|-------|-------------|-------------|
| Systolic | 70–250 | systolic > diastolic |
| Diastolic | 40–150 | — |
| Hb | 3.0–18.0 | — |
| Month | 1–9 | — |

Re-ask script example: *"Didi, BP 150 by 950 sunai diya, yeh sahi nahi lag raha. Kripya BP dobara batayein."*

---

## 7. Conversation state machine (`src/state/visitMachine.js`)

Pure reducer (`useReducer`), no React inside, so it can be unit-tested.

```
IDLE → CONSENT                        (app speaks consent line, listens once)
CONSENT → VISIT_LISTENING             ("haan / ho / हो" or tap ✓)
CONSENT → IDLE                        (refusal → "Theek hai, recording nahi hogi" + manual form)
VISIT_LISTENING → PROCESSING          ("End Visit" tap or "visit khatam / भेट संपली")
PROCESSING → AWAITING_CONFIRM_NUMBER  (a vital heard with confidence < 0.75: "Aapne BP 140 by 90 bola, sahi hai?")
AWAITING_CONFIRM_NUMBER → PROCESSING  (yes keeps it; no / new number replaces it)
PROCESSING → AWAITING_MISSING_VITAL   (BP or month missing/implausible)
AWAITING_MISSING_VITAL → LISTENING → PROCESSING (merge; retry ≤ 2, then MANUAL_ENTRY)
PROCESSING → CONFIRMING               (spoken read-back of all vitals)
CONFIRMING → TRIAGED                  ("haan / ho / sahi hai" or tap ✓)
CONFIRMING → PROCESSING               ("nahi, BP 140 by 90" → correction merges)
TRIAGED → SAVED                       (auto-save to log)
any → ERROR                           (recoverable, shows reason + retry)
```

- Consent script (hi): *"Namaste, main Sahaara AI hoon. Didi aapki baatcheet note karne ke liye recording karungi. Kya aap raazi hain?"* Show a 🔴 "Recording" indicator for the whole visit. No audio is stored, only text.
- Ask for one missing vital per turn: BP first, then month.
- The confirm card is **editable**: tapping any field opens a numeric/text input; edits are marked "edited by ASHA" in the log.
- Hb is optional: never block on it, but mention "Hb not recorded" on the slip.
- Merging: a follow-up fills only empty fields, except in a correction turn, where it overwrites.

---

## 8. Clinical risk triage engine (`src/clinical/riskEngine.js`)

Pure function: `triage(visit) → { level, reasons[], action, facility, ttsScript }`. Every rule that fires adds a human-readable reason, shown on screen as "Why this alert" chips.

| Level | Any of these triggers it | Action |
|-------|--------------------------|--------|
| 🔴 **EMERGENCY** | BP ≥ 160 systolic OR ≥ 110 diastolic · bleeding · convulsions · BP ≥ 140/90 with headache, blurred vision or severe abdominal pain · leaking fluid before month 9 | Call **108** now, refer to FRU / district hospital |
| 🟠 **HIGH** | BP ≥ 140 OR ≥ 90 · Hb < 7 · edema + (headache or dizziness or blurred vision) · reduced fetal movement · breathlessness | Refer to PHC/CHC **today** |
| 🟡 **MODERATE** | BP 130–139 or 85–89 (recheck in 1 week) · Hb 7.0–9.9 · fever · weakness · isolated edema | Next ANC visit early, IFA counselling, PHC within 1 week |
| 🟢 **NORMAL** | None of the above, BP and month present | Routine ANC schedule |

**Rule details:**
- BP thresholds apply to systolic OR diastolic, whichever is worse.
- Gestation-aware label: high BP before 20 weeks (month ≤ 5) → "possible chronic hypertension"; after → "possible pre-eclampsia / gestational hypertension". Use "possible" — this is screening, not diagnosis.
- Hb 10.0–10.9 → "mild anaemia" note at NORMAL level (counselling only).
- Highest level wins, and all reasons are listed.
- Show a footer on every result: *"Decision support based on standard ANC danger signs. Not a diagnosis. Follow ANM / MO advice."*
- Put threshold constants in one config object at the top of the file, with a comment citing the source guideline (MoHFW ANC guidelines / PMSMA high-risk criteria). Judges will ask.

---

## 9. Output: spoken result, referral slip, visit log (`src/clinical/referral.js`)

**Spoken result** (in the selected language), e.g. HIGH, Hindi:
*"Sunita Patil ka BP 150 by 95 hai, aur pairon mein sujan aur chakkar hai. Yeh high risk hai. Aaj hi PHC refer karein."*

**Referral / WhatsApp slip** (plain text, bilingual header):

```
🔴 HIGH RISK — ANC Referral | Sahaara AI
Date: 27 Nov 2026, 12:40
Patient: Sunita Patil | Month: 8
BP: 150/95 | Hb: not recorded
Symptoms: swelling of feet, dizziness
Reasons: BP ≥ 140/90; edema with dizziness (possible pre-eclampsia)
Action: Refer to PHC today. Danger signs → call 108.
ASHA: ______  Village: ______
```

- Buttons: **Copy** (`navigator.clipboard`) and **Share on WhatsApp** (`https://wa.me/?text=` + `encodeURIComponent(slip)` — needs no key).
- ASHA name and village are set once in a small settings sheet and saved in `localStorage`.

**Next follow-up date (P0):** on save, compute and show it on the result card, the slip and the log: EMERGENCY / HIGH / MODERATE → **+15 days** (EMERGENCY also says "108 now"), NORMAL → **+30 days**. Date shown as `11 Dec 2026` plus in words (*"15 din baad"*). The patient's card in the morning queue uses this date.

**Today's Visit Log** (`localStorage` key `sahara.visits.v1`):
- Seed 2 sample records on first load only (flag key `sahara.seeded`).
- Sort by risk (EMERGENCY first), then by time.
- Counters at the top: total visits / high-risk / referred.
- "Clear log" button with a confirm dialog. Data never leaves the device (state this in the UI and README).

---

## 10. Optional Gemini BYOK (`src/nlp/optionalGemini.js`)

- Key input in the settings sheet, stored in `sessionStorage` only (gone when the tab closes), never logged.
- Use it only for **extraction**: send the transcript, ask for JSON matching the parser schema (structured output). Model name lives in a config constant, not hardcoded inline.
- **Always** run the local parser too. Merge: Gemini fills fields the local parser missed; then validate.js and riskEngine.js run as normal. The LLM never sets the risk level.
- 5 s timeout, or any error → silently fall back to local, with a small toast.
- Badge states: `API key not set — using Built-in Clinical NLP Engine` / `Gemini-assisted extraction ✓` / `Gemini unavailable — using Built-in Engine`.

---

## 11. UI and accessibility (`src/App.jsx`, `src/components/*`, `src/App.css`)

- Single screen, mobile-first (360 px wide target), large mic button (≥ 96 px), thumb-reachable.
- Risk shown with **colour + icon + word** (never colour alone).
- Transcript with extracted values highlighted (from `spans`) so judges can see the parser working.
- Self-host Noto Sans Devanagari (no CDN calls; the app must load without internet apart from STT).
- Language toggle switches UI labels, TTS scripts and STT `lang` together.
- Minimum body text 16 px, high contrast (WCAG AA).

---

## 12. Tests (`src/__tests__/`) — new

Vitest, no browser required:
- `parser.test.js` — 25+ real-style transcripts: Devanagari, romanized, Marathi, mixed, number words, negation, corrections.
- `riskEngine.test.js` — boundary cases (139/89, 140/90, 159/109, 160/110, Hb 6.9/7.0/9.9/10.0), combination rules, highest-level-wins.
- `conversation.test.js` — 10+ dialogues (see §5.1): yes/no pairing, denial, answer with extra content, unanswered question, Marathi हो/नाही, vital corrected later.
- `visitMachine.test.js` — consent accept/refuse, low-confidence confirm, missing BP flow, retry limit, correction merge.

Run `npm test` in the Docker build stage, so a broken parser fails the build. Report the pass count in the README.

---

## 13. File structure

```text
sahara-ai/
├── Dockerfile
├── docker-compose.yml
├── .dockerignore
├── package.json / package-lock.json   # lockfile committed so npm ci works
├── vite.config.js
├── index.html
├── README.md
├── public/fonts/NotoSansDevanagari-*.woff2
└── src/
    ├── main.jsx
    ├── App.jsx                     # layout + wiring only
    ├── App.css
    ├── components/
    │   ├── MicButton.jsx
    │   ├── TranscriptView.jsx      # highlighted spans
    │   ├── PromptCard.jsx          # missing-vital question
    │   ├── PatientCard.jsx         # confirm / correct
    │   ├── RiskResult.jsx          # level + why-chips + slip
    │   ├── VisitLog.jsx
    │   └── SettingsSheet.jsx       # ASHA name, village, Gemini key
    │   └── MorningQueue.jsx        # P1
    ├── asr/
    │   ├── index.js                # provider interface
    │   ├── webSpeech.js
    │   └── gnani.js                # documented stub
    ├── hooks/useSpeech.js          # wraps asr + TTS + capability detection
    ├── state/visitMachine.js       # reducer
    ├── nlp/
    │   ├── lexicon.js
    │   ├── normalize.js
    │   ├── medicalParser.js
    │   ├── conversation.js         # Q&A pairing
    │   ├── intents.js              # morning query + Ask Didi intent matching (P1/P2)
    │   ├── validate.js
    │   └── optionalGemini.js
    ├── clinical/
    │   ├── riskEngine.js
    │   ├── scripts.js              # hi / mr TTS templates
    │   └── referral.js
    ├── data/sampleData.js          # seed log + 5 voice samples
    └── __tests__/
```

---

## 14. Docker

**Dockerfile** (multi-stage):
```dockerfile
FROM node:20-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm test -- --run && npm run build

FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf   # SPA fallback: try_files $uri /index.html
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
```

**docker-compose.yml:**
```yaml
services:
  sahara:
    build: .
    ports:
      - "3000:80"
```

Check on a clean machine: `git clone` → `docker compose up --build` → open `http://localhost:3000` → run all 5 sample chips.

---

## 15. README must include

1. One-line pitch + screenshot/GIF.
2. **Run:** `docker compose up --build` → `http://localhost:3000`. Local: `npm install && npm run dev`.
3. **Browser note:** use Chrome/Edge for live voice; sample chips and typed input work everywhere.
4. **3-minute judge demo script:** Normal (Hindi) → Missing BP (multi-turn) → Pre-eclampsia (red + WhatsApp slip) → Marathi anaemia.
5. Architecture diagram (pipeline from §2).
6. Risk rules table with guideline sources.
7. Test results (count passing).
8. Limitations: STT needs internet; screening, not diagnosis; not clinically validated; data stays in browser.
9. Roadmap (one line each): offline STT (Vosk/Whisper-tiny), more languages, ABDM / RCH-portal export.

---

## 16. Definition of done (P0 checklist)

- [ ] Clean clone + `docker compose up --build` works, no keys, no manual steps.
- [ ] All 5 sample chips run the full pipeline, including TTS and the multi-turn question.
- [ ] Live Hindi speech in Chrome produces a correct triage for the pre-eclampsia script.
- [ ] Marathi works even when no `mr-IN` TTS voice is installed.
- [ ] "Bleeding nahi hai" does **not** trigger EMERGENCY.
- [ ] "BP 150 by 950" triggers a re-ask, not a triage.
- [ ] All tests pass during the Docker build.
- [ ] WhatsApp share opens with the slip pre-filled.
- [ ] Conversation sample "Chakkar aa rahe hain kya?" → "Haan didi" adds dizziness; "Khoon toh nahi aa raha?" → "Nahi" does not add bleeding.
- [ ] Consent is asked before listening starts; refusal leads to the manual form.
- [ ] Low-confidence BP sample triggers the spoken "sahi hai?" check.
- [ ] Saved visit shows the correct follow-up date (+15 / +30).

---

## 17. Morning Priority Queue (`src/components/MorningQueue.jsx`) — P1

- Top of the screen: patient cards from `sampleData.js` (6 seeded patients) + saved visits.
- Sort: EMERGENCY/HIGH first → overdue follow-ups (days overdue) → due today → routine. Colour + icon + word: 🔴 High risk, 🟡 Due, 🟢 Routine.
- Each card: name, month, last risk, "due in X days / X days overdue".
- Voice query (mic on the queue, single-answer mode): *"Aaj kiske ghar pehle jaana hai?"* / *"आज पहिले कोणाकडे जायचं?"* → intent `NEXT_VISIT` (keyword match in `intents.js`) → app speaks *"Sabse pehle Sunita Devi ke ghar jaiye, unka BP high tha aur visit 2 din overdue hai."* and highlights + scrolls to the card. Also a sample chip for the same query.
- Tapping a card pre-fills the patient name and month for the next visit.

## 18. Print Register — P1

- "Print Register" button on the Visit Log → `window.print()`.
- `@media print` CSS: hide everything except a table titled **"ANC Home Visit Register (prototype format)"** with columns: Sr, Date, Patient, Month, BP, Hb, Symptoms, Risk, Action, Next visit, ASHA signature. Header shows ASHA name, village, date.
- Do not call it an official government format.

## 19. "Ask Didi" chip — P2 (only if everything above is done)

- A chip inside the visit: "Didi se poochein". Single-answer listen: *"Pairon mein sujan aur sir dard hai, kya karun?"*
- Runs the **same** normalize → parser → riskEngine on the question text, then speaks the `action` and shows it as a card: *"Yeh high BP ka lakshan ho sakta hai. BP check karein aur aaj hi PHC bhejein."*
- No new medical logic and no free-text generation. If nothing is matched: *"Iske liye ANM didi ya PHC se baat karein."*
