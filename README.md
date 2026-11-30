# 🩺 Sahaara AI — ASHA ANC Sahayak

**ASHA didi baat karti hain, Sahaara AI likhta hai.**
*She talks. Sahaara writes.*

A voice-first Antenatal Care (ANC) visit copilot for India's ASHA workers. It listens to the normal conversation between an ASHA worker and a pregnant mother's family in **Hindi, Marathi or Hinglish**, and turns it into a structured visit record, an explainable risk alert, a WhatsApp referral slip and the next follow-up date. No typing, and no API key needed.

Built for **India Runs on Voice — Scaler × Wispr Flow Hackathon 2026** · Healthcare track · Built by voice with Wispr Flow.

| | |
|---|---|
| 🌐 **Live app** | https://sahaara-ai-mauve.vercel.app/ (open in Chrome, allow the microphone) |
| 🎥 **Demo video (3 min)** | `ADD YOUR YOUTUBE / DRIVE LINK` |
| 🐳 **Run locally** | `docker compose up --build` → http://localhost:3000 |
| ✅ **Tests** | 105 / 105 passing (Vitest, 4 suites) |
| 🔑 **API keys** | None required |

---

## 💡 The problem

India has about **10 lakh ASHA workers**. They visit every home in the village, follow every pregnancy, and decide when a mother needs a doctor.

What their day looks like now:
- Paper registers and English, typing-heavy apps, even though many ASHA workers are more comfortable speaking than typing.
- Visit notes get written twice: once in a diary at the home, then again in a register or app in the evening.
- Danger signs (high BP, severe anaemia, bleeding) depend on the worker remembering and cross-checking thresholds in the middle of a conversation.
- The 15-day and 30-day follow-ups are easy to lose track of across dozens of homes.

Simple voice tools make a dangerous mistake. If the ASHA asks *"Khoon toh nahi aa raha?"* (no bleeding, right?) and the family says *"Nahi"*, a keyword matcher sees "khoon" and raises a false emergency.

## ✨ The solution: one voice flow, start to finish

```
Morning queue ──► Start visit ──► Verbal consent ──► Natural conversation
                                                         │
          ┌──────────────────────────────────────────────┘
          ▼
Fields fill in live ──► Re-ask if a number looks wrong ──► Editable review card
          │
          ▼
Risk level + "Why this alert" ──► Spoken guidance ──► WhatsApp referral + next visit date
```

### What makes it different

| | Feature | Why it matters |
|---|---------|----------------|
| ⭐ | **Conversation Mode (Q&A pairing)** | Understands question → answer: *"Chakkar aa rahe hain kya?" → "Haan didi"* adds dizziness. *"Khoon toh nahi aa raha?" → "Nahi"* marks bleeding as **negated**, so there's no false emergency. |
| 🗣️ | **Devanagari-first parsing** | Chrome returns Hindi/Marathi speech in Devanagari. The custom normalizer handles `१५०`, spoken numbers (*"एक सौ पचास"* → 150), ordinals (*आठवां महीना*), BP, Hb, weeks and 12 ANC danger signs. |
| 🛡️ | **Safety before speed** | Asks for verbal consent before listening. If a number is implausible (*BP 150/950*) or heard with confidence below 0.75, the app asks again instead of guessing. The ASHA reviews and edits everything before saving. |
| 📋 | **Explainable triage** | Deterministic rules based on MoHFW ANC / PMSMA danger signs: EMERGENCY / HIGH / MODERATE / NORMAL, with a reason chip for every rule that fired. **No LLM ever decides the risk level.** |
| 📲 | **Action, not just data** | Spoken guidance in the worker's language, a one-tap WhatsApp referral slip, and an automatic follow-up date (+15 days for risk cases, +30 days for routine). |
| 🌅 | **Morning priority queue** | *"Aaj kiske ghar pehle jaana hai?"* → the app answers out loud and highlights the most urgent mother. |
| 🖨️ | **Print register** | The day's visits, printed as a register sheet in one click. |
| 💬 | **Ask Sahaara** | Quick protocol questions by voice, answered from the same rule engine. |
| 🌐 | **EN · हिंदी · मराठी** | The whole UI switches language, not just the speech. Hindi voice fallback when no Marathi TTS voice is installed. |

Two capture modes: **Quick dictation** (the ASHA speaks the visit herself) and **Guided conversation** (question by question with the family).

---

## 🎙️ Built by voice with Wispr Flow

This app was built hands-free. Every build prompt, edit and bug fix was dictated with **Wispr Flow** into an AI coding agent, in English, and in Hinglish when that was faster.

https://github.com/user-attachments/assets/542a8bb1-c6d9-4d98-aca7-8724ef29f0b3

**Example prompts dictated (not typed):**
- *"Build conversation pairing so that a symptom in the ASHA's question plus haan in the answer adds the symptom, and nahi marks it negated so no false alarm fires."*
- *"Add a Devanagari normalizer that converts Hindi and Marathi digits, spoken numbers like ek sau pachaas, and ordinals like aathva mahina into structured clinical fields."*
- *"Re-ask the user if BP or Hb is implausible or speech confidence is below 0.75, and show an editable confirmation card before saving."*

**Why this matters:** We built a voice-first product for frontline workers who would rather speak than type, and we built it the exact same way.

---

## 🏗️ Architecture

```mermaid
flowchart LR
  A[🎤 Web Speech API<br/>hi-IN · mr-IN] --> B[Normalizer<br/>Devanagari digits,<br/>number words, lexicon]
  S[Sample conversations<br/>/ typed input] --> B
  B --> C[Medical parser<br/>vitals + 12 danger signs<br/>+ negation]
  C --> D[Conversation pairing<br/>question ↔ haan / nahi]
  D --> E[Validation<br/>plausibility + confidence < 0.75]
  E --> F[Visit state machine<br/>consent → listen → clarify → confirm]
  F --> G[Risk engine<br/>deterministic MoHFW / PMSMA rules]
  G --> H[Spoken guidance · WhatsApp slip<br/>follow-up date · visit log]
```

| Layer | Tech |
|-------|------|
| Frontend | React 19 + Vite, mobile-first CSS, self-hosted Noto Sans Devanagari |
| Speech | Browser Web Speech API (STT + TTS); pluggable ASR interface with a Gnani.ai adapter **stub** for production |
| Language & clinical logic | Custom JavaScript: normalizer, parser, conversation pairing, validation, reducer state machine, risk engine (~7,000 lines of original code) |
| Storage | Browser `localStorage`; visit data never leaves the device |
| Optional | Bring-your-own Gemini key for extra extraction help (session-only; the rule engine still decides risk) |
| Tests | Vitest, 105 tests: parser, conversation, risk engine, state machine |
| Deploy | Multi-stage Docker (tests → build → nginx on port 3000) · Vercel |

---

## ⚙️ Run it (zero API keys)

**Docker (recommended):**
```bash
git clone https://github.com/VEDIKAGULWANI/Sahaara-ai.git
cd Sahaara-ai
docker compose up --build
```
Open http://localhost:3000. The build runs all 105 tests first, so a broken parser fails the build.

**Local:**
```bash
npm ci
npm test -- --run
npm run dev
```

**Browser:** use Chrome or Edge for live voice. The sample conversation chips and the "Type instead" box work in any browser, with no mic needed.

---

## 🎬 Try it in 2 minutes

1. **Ask Sahaara / Queue** → tap the mic, say *"Aaj kiske ghar pehle jaana hai?"*
2. **Start a New Visit** → say *"haan"* to consent → try this conversation:
   - *"Patient ka naam Sunita Patil hai. Aathva mahina chal raha hai."*
   - *"BP ek sau pachaas by pachaanve aaya hai."*
   - *"Chakkar aa rahe hain kya?"* → *"Haan didi."*
   - *"Khoon toh nahi aa raha?"* → *"Nahi."*
   - *"Pairon mein sujan hai kya?"* → *"Haan didi."*
3. **End visit** → review the card → **HIGH risk**: dizziness + swelling + BP 150/95, bleeding marked negated.
4. No mic? Tap any sample: **Normal (Hindi) · Pre-eclampsia · Missing BP · Marathi anaemia · Emergency bleeding**.

---

## 🩺 Risk rules

| Level | Triggers (any) | Action |
|-------|----------------|--------|
| 🔴 EMERGENCY | BP ≥ 160/110 · bleeding · convulsions · BP ≥ 140/90 with headache, blurred vision or severe abdominal pain · leaking fluid before month 9 | Call 108, refer to FRU / district hospital |
| 🟠 HIGH | BP ≥ 140/90 · Hb < 7 · swelling + headache/dizziness/blurred vision · reduced fetal movement · breathlessness | Refer to PHC/CHC today |
| 🟡 MODERATE | BP 130–139 / 85–89 · Hb 7.0–9.9 · fever · weakness · swelling alone | Early ANC visit, IFA counselling |
| 🟢 NORMAL | None of the above | Routine ANC schedule |

Thresholds live in one config object in `src/clinical/riskEngine.js`, referencing MoHFW ANC guidelines and PMSMA high-risk pregnancy criteria.

> ⚠️ Sahaara AI is screening support, not a diagnosis. It has not been clinically validated. ASHA workers should always follow ANM / Medical Officer advice.

---

## 🚧 Honest limitations

- **Speech recognition needs internet.** Chrome's Web Speech API sends audio to the browser's speech service. Parsing, triage and the visit log run in the browser and keep data on the device.
- Accuracy depends on the browser's Hindi/Marathi recognition. Noisy homes and strong dialects will cause mistakes, which is why the app re-asks and lets the ASHA edit everything before saving.
- No speaker diarization: conversation pairing works on the order of turns.
- Gnani.ai is a documented adapter stub, not a live integration.

## 🛣️ Roadmap

- Gnani.ai / offline Indic ASR for noisy rural homes
- Proper offline mode (service worker) and sync
- Field testing with ASHA workers and ANMs in Maharashtra
- Export to RCH / ABDM formats
- More languages: Gujarati, Kannada, Telugu

---

## 👩‍💻 Team

**Team Sahaara** — Vedika Gulwani & Leena Gulwani.

*Sahaara AI — ASHA didi ki awaaz, har maa ka sahaara.*
