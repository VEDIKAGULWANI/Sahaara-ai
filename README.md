# Sahaara AI — ASHA ANC Sahayak

**A voice-first ANC visit companion that helps ASHA workers turn a family conversation into a clear next step for maternal care.**

> Mobile-first prototype preview: the app combines a guided visit, locally stored visit history, and explainable risk cards. Run it locally or with Docker to explore the interface.

## Run the app

### Docker (recommended for the demo)

```bash
docker compose up --build
```

Open [http://localhost:3000](http://localhost:3000). The multi-stage image runs the test suite and production build, then serves the static app with nginx. Stop it with `Ctrl+C`.

### Local development

```bash
npm install
npm run dev
```

Vite prints the local URL after startup. Production assets can be generated with `npm run build` and tests run with `npm test -- --run`.

## Browser and connectivity

Use Chrome or Edge for live speech input and speech output. Browser speech recognition availability and language support vary, and Web Speech recognition may require internet access. The sample transcript chips and typed input provide a mic-free fallback. The interface, bundled Devanagari font, triage rules, and visit log run in the browser without an application API key. Visit records are stored in browser local storage and stay on that device.

## Three-minute judge demo

1. **Normal ANC, Hindi (about 35 sec):** start a visit and play “Normal ANC.” Review the parsed vitals and routine risk result; show the 30-day follow-up.
2. **Missing BP, multi-turn (about 35 sec):** play “Incomplete — Missing BP.” When the app asks for BP, tap “Play sample answer” or type `बीपी 134 बाय 86 है`. Review the completed visit summary.
3. **Pre-eclampsia screening, Hindi (about 50 sec):** play “High-Risk Pre-eclampsia.” Confirm the low-confidence BP when asked. Review the risk explanation and same-day referral guidance; use Copy Slip or WhatsApp Share.
4. **Marathi anaemia (about 40 sec):** switch to मराठी and play “Marathi Visit with Anaemia.” Show the high-risk result and Marathi guidance.
5. **Emergency signs and local log (about 20 sec):** play “Emergency — Bleeding,” review the critical banner and 108 guidance, then open the visit log to show saved records and follow-up dates.

## Visit architecture

```mermaid
flowchart LR
  Q[Morning queue / new visit] --> C[Consent]
  C --> S[Live speech or demo transcript]
  S --> P[Normalize and parse conversation]
  P --> V[Validate and re-ask missing or uncertain values]
  V --> R[Review and edit visit summary]
  R --> T[Deterministic NHM risk engine]
  T --> O[Guidance and referral slip]
  O --> L[Local visit log and follow-up]
```

The NLP modules extract visit facts; plausibility checks can request clarification. Risk classification is computed locally by the deterministic clinical rule engine. Optional extraction assistance does not set the risk tier.

## Risk rules shown in the prototype

These are screening rules implemented in `src/clinical/riskEngine.js`. The project brief cites MoHFW/NHM ANC guidance and PMSMA high-risk pregnancy criteria as the basis; local clinical protocols and a qualified provider take precedence.

| Tier | Implemented triggers (highest tier wins) | Prototype next step |
| --- | --- | --- |
| **CRITICAL** | Systolic BP ≥160 or diastolic BP ≥110; bleeding; convulsions; BP ≥140/90 with headache, blurred vision, or severe abdominal pain; leaking fluid before month 9 | Call 108 and refer to FRU / district hospital immediately |
| **HIGH** | BP ≥140 systolic or ≥90 diastolic; Hb <7 g/dL; edema with headache, dizziness, or blurred vision; reduced fetal movement; breathlessness; term leaking fluid | Same-day PHC / CHC assessment |
| **MODERATE** | BP 130–139 systolic or 85–89 diastolic; Hb 7.0–9.9 g/dL; fever; marked weakness; isolated edema; standalone headache or dizziness | Early review, counselling, and follow-up |
| **LOW** | No higher-tier rule triggered | Routine ANC care and follow-up |

Follow-up is set to **15 days** for CRITICAL, HIGH, and MODERATE, and **30 days** for LOW. A critical result also says to call 108 now. Each result includes the screening disclaimer: it is decision support, not a diagnosis; follow ANM / MO advice.

## Tests

Last verified with:

```text
npm test -- --run
Test Files  4 passed (4)
Tests      105 passed (105)
```

The Docker build runs the same test command before `npm run build`.

## Built by voice with Wispr Flow

Sahaara AI was shaped around voice-first field work: concise spoken prompts, conversation samples for mic-free judging, and a review step that keeps the ASHA in control of the recorded facts.

## Limitations

- Browser speech recognition support varies by browser and language and may require an internet connection.
- This is a prototype for screening support, not a diagnosis or a substitute for an ANM, medical officer, or local referral protocol.
- The rules and sample flows have not been clinically validated for deployment.
- Visit data stays in this browser’s local storage. Clearing browser data removes it; it is not synced or backed up.
- ASR provider integrations such as Gnani are configuration stubs; the local clinical risk engine remains deterministic.

## Roadmap

- **Offline speech recognition:** evaluate Vosk or Whisper-tiny for supported low-connectivity devices.
- **More languages:** add locally reviewed prompts, speech support, and clinical UI translations for additional Indian languages.
- **ABDM / RCH export:** explore secure, consent-based interoperability with approved maternal-care systems.
