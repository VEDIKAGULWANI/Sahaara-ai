/**
 * Deterministic ANC visit state machine / reducer (BRIEF §7).
 *
 * Pure reducer — no React imports — so it can be unit-tested directly with
 * `visitReducer(state, action)` and mounted in React with `useReducer`.
 *
 * State graph (BRIEF §7):
 *   IDLE ──────────────────────────────────────────────────────► CONSENT
 *   CONSENT ──► VISIT_LISTENING  (consent: "haan/ho/हो" or tap ✓)
 *   CONSENT ──► IDLE             (refusal → manual form banner)
 *   VISIT_LISTENING ──► PROCESSING  ("End Visit" / "visit khatam")
 *   PROCESSING ──► AWAITING_CONFIRM_NUMBER  (vital confidence < 0.75)
 *   AWAITING_CONFIRM_NUMBER ──► PROCESSING  (yes keeps; no/new number replaces)
 *   PROCESSING ──► AWAITING_MISSING_VITAL   (BP or month missing/implausible)
 *   AWAITING_MISSING_VITAL ──► VISIT_LISTENING (re-ask; ≤ 2 retries)
 *   AWAITING_MISSING_VITAL ──► MANUAL_ENTRY    (3rd failure → manual field)
 *   PROCESSING ──► CONFIRMING    (spoken read-back of all vitals)
 *   CONFIRMING ──► TRIAGED       ("haan/sahi hai" or tap ✓)
 *   CONFIRMING ──► PROCESSING    ("nahi, BP 140/90" → correction merges)
 *   TRIAGED ──► SAVED            (auto-save to localStorage visit log)
 *   any ──► ERROR                (recoverable: shows reason + retry action)
 *
 * Modes (BRIEF §5):
 *   "quick"        — ASHA dictates the whole visit in one continuous stream.
 *   "conversation" — guided Q&A step-by-step (uses conversation.js).
 *
 * localStorage key: `sahara.visits.v1` (BRIEF §9).
 */

import { CONSENT_SCRIPTS, REASK_SCRIPTS } from '../clinical/scripts.js';
import { triage } from '../clinical/riskEngine.js';
import { computeFollowUpDate } from '../clinical/referral.js';
import { classifyAnswerPolarity, processDialogue } from '../nlp/conversation.js';
import { parseTranscript } from '../nlp/medicalParser.js';
import { validateVisit } from '../nlp/validate.js';

// ─── Constants ────────────────────────────────────────────────────────────────

export const VISIT_STATES = {
  IDLE: 'IDLE',
  CONSENT: 'CONSENT',
  VISIT_LISTENING: 'VISIT_LISTENING',
  PROCESSING: 'PROCESSING',
  AWAITING_CONFIRM_NUMBER: 'AWAITING_CONFIRM_NUMBER',
  AWAITING_MISSING_VITAL: 'AWAITING_MISSING_VITAL',
  CONFIRMING: 'CONFIRMING',
  TRIAGED: 'TRIAGED',
  SAVED: 'SAVED',
  MANUAL_ENTRY: 'MANUAL_ENTRY',
  ERROR: 'ERROR',
};

export const VISIT_ACTIONS = {
  // Lifecycle
  START_VISIT: 'START_VISIT',
  CONSENT_ACCEPT: 'CONSENT_ACCEPT',
  CONSENT_REFUSE: 'CONSENT_REFUSE',
  END_VISIT: 'END_VISIT',
  // Speech segments
  ADD_SEGMENT: 'ADD_SEGMENT',
  SUBMIT_TYPED: 'SUBMIT_TYPED',
  // Validation / re-ask
  CONFIRM_NUMBER: 'CONFIRM_NUMBER',       // "yes it's correct" for low-confidence vital
  REJECT_NUMBER: 'REJECT_NUMBER',         // "no" or correction for low-confidence vital
  SUBMIT_REASK_ANSWER: 'SUBMIT_REASK_ANSWER', // answer to missing/invalid vital
  SKIP_REASK: 'SKIP_REASK',              // ASHA skips optional field re-ask
  // Confirm card
  CONFIRM_SAVE: 'CONFIRM_SAVE',          // "haan" or tap ✓ on confirm card
  REJECT_CONFIRM: 'REJECT_CONFIRM',      // voice correction on confirm card
  // Inline edits
  EDIT_FIELD: 'EDIT_FIELD',
  // Mode / language
  SWITCH_MODE: 'SWITCH_MODE',
  SET_LANG: 'SET_LANG',
  // Persistence
  SAVE_VISIT: 'SAVE_VISIT',
  // Error recovery
  RETRY: 'RETRY',
  RESET: 'RESET',
  // Internal (also exported so tests can dispatch them directly)
  _PROCESS: '_PROCESS',
  _ERROR: '_ERROR',
};

export const VISIT_MODES = {
  QUICK: 'quick',
  CONVERSATION: 'conversation',
};

/** localStorage key for the today's visit log (BRIEF §9) */
export const VISIT_LOG_KEY = 'sahara.visits.v1';
/** localStorage flag for first-load seeding */
export const VISIT_SEEDED_KEY = 'sahara.seeded';
/** Max voice re-asks per field before falling back to MANUAL_ENTRY (BRIEF §7) */
export const MAX_REASK_RETRIES = 2;
/** STT confidence threshold below which a number triggers a spoken confirmation (BRIEF §3.1) */
export const LOW_CONFIDENCE_THRESHOLD = 0.75;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function emptyVisit() {
  return {
    patientName: null,
    gestationMonth: null,
    gestationWeeks: null,
    systolicBP: null,
    diastolicBP: null,
    hemoglobin: null,
    symptoms: [],
    negated: [],
  };
}

function emptyReask() {
  return null;
}

/** Build the initial machine state */
export function createInitialState(options = {}) {
  return {
    phase: VISIT_STATES.IDLE,
    mode: options.mode === VISIT_MODES.CONVERSATION ? VISIT_MODES.CONVERSATION : VISIT_MODES.QUICK,
    lang: options.lang === 'mr' ? 'mr' : 'hi',

    // Clinical data for the in-progress visit
    visit: emptyVisit(),
    segments: [],            // accumulated { text, confidence, t } final segments
    history: [],             // field-change history for read-back and audit

    // Validation / re-ask
    pendingReask: emptyReask(),   // { field, kind, prompt, prompts, retries }
    lowConfirmPending: null,      // { field, value, prompt, prompts, segment }

    // Confirm step
    summaryText: null,
    triageResult: null,

    // Inline edits on confirm card
    editedFields: [],

    // Saved log entry (after SAVED)
    savedEntry: null,

    // Error state
    errorMessage: null,
    errorRecoverable: true,
    previousPhase: null,

    // Per-field retry counters
    reaskRetries: {},

    // Fields the ASHA explicitly skipped (optional fields like hemoglobin)
    skippedFields: [],

    // Set to true once user has confirmed a low-confidence BP (stops re-triggering)
    bpConfidenceConfirmed: false,

    // Pre-loaded patient from morning queue
    prefillPatient: options.prefillPatient ?? null,

    // Visit start timestamp
    startedAt: null,
  };
}

/** Merge freshly extracted entities into existing visit (non-overwriting by default for fill-only merges) */
function mergeExtracted(currentVisit, extracted, overwrite = false) {
  const next = { ...currentVisit };
  const history = [];

  if (extracted.patientName && (overwrite || !next.patientName)) {
    if (next.patientName && next.patientName !== extracted.patientName) {
      history.push({ field: 'patientName', previous: next.patientName, next: extracted.patientName });
    }
    next.patientName = extracted.patientName;
  }

  if (extracted.gestationMonth != null && (overwrite || next.gestationMonth == null)) {
    if (next.gestationMonth != null && next.gestationMonth !== extracted.gestationMonth) {
      history.push({ field: 'gestationMonth', previous: next.gestationMonth, next: extracted.gestationMonth });
    }
    next.gestationMonth = extracted.gestationMonth;
  }

  if (extracted.gestationWeeks != null && (overwrite || next.gestationWeeks == null)) {
    next.gestationWeeks = extracted.gestationWeeks;
  }

  if (extracted.systolicBP != null && extracted.diastolicBP != null &&
      (overwrite || next.systolicBP == null || next.diastolicBP == null)) {
    if (next.systolicBP != null && next.diastolicBP != null &&
        (next.systolicBP !== extracted.systolicBP || next.diastolicBP !== extracted.diastolicBP)) {
      history.push({
        field: 'bp',
        previous: `${next.systolicBP}/${next.diastolicBP}`,
        next: `${extracted.systolicBP}/${extracted.diastolicBP}`,
      });
    }
    next.systolicBP = extracted.systolicBP;
    next.diastolicBP = extracted.diastolicBP;
  }

  if (extracted.hemoglobin != null && (overwrite || next.hemoglobin == null)) {
    if (next.hemoglobin != null && next.hemoglobin !== extracted.hemoglobin) {
      history.push({ field: 'hemoglobin', previous: next.hemoglobin, next: extracted.hemoglobin });
    }
    next.hemoglobin = extracted.hemoglobin;
  }

  // Symptoms: union; negated wins locally
  const symptomsSet = new Set(next.symptoms);
  const negatedSet = new Set(next.negated);
  for (const tag of extracted.symptoms || []) {
    negatedSet.delete(tag);
    symptomsSet.add(tag);
  }
  for (const tag of extracted.negated || []) {
    symptomsSet.delete(tag);
    negatedSet.add(tag);
  }
  next.symptoms = [...symptomsSet];
  next.negated = [...negatedSet];

  return { visit: next, historyEntries: history };
}

/** Check whether a text is a consent affirmation */
function isConsentAcceptance(text) {
  if (!text || typeof text !== 'string') return false;
  const norm = text.trim().toLowerCase();
  // Split on whitespace and check each token against an accept-set.
  // \b word boundaries don't work for Devanagari script, so we use token matching.
  const tokens = norm.split(/\s+/);
  const ACCEPT = new Set([
    'haan', 'han', 'ha', 'ji', 'ho', 'hoy', 'yes', 'barobar', 'sahi',
    'theek', 'bilkul', 'ok', 'okay',
    'हाँ', 'हां', 'हा', 'जी', 'हो', 'होय', 'बरोबर', 'सही', 'ठीक', 'बिल्कुल',
  ]);
  return tokens.some(t => ACCEPT.has(t));
}

/** Build a visit log entry for localStorage from triaged machine state */
function buildLogEntry(state, triageResult, followUp, nowMs) {
  return {
    id: `visit-${nowMs}`,
    timestamp: nowMs,
    startedAt: state.startedAt ?? nowMs,
    patientName: state.visit.patientName,
    village: state.prefillPatient?.village ?? null,
    gestationMonth: state.visit.gestationMonth,
    gestationWeeks: state.visit.gestationWeeks,
    systolicBP: state.visit.systolicBP,
    diastolicBP: state.visit.diastolicBP,
    hemoglobin: state.visit.hemoglobin,
    symptoms: [...state.visit.symptoms],
    negated: [...state.visit.negated],
    riskLevel: triageResult.level,
    briefLevel: triageResult.briefLevel,
    reasons: triageResult.reasons,
    flags: triageResult.flags,
    action: triageResult.action,
    facility: triageResult.facility,
    followUpDays: followUp.days,
    nextFollowUpDate: followUp.isoDate,
    followUpFormatted: followUp.formatted,
    editedByAsha: state.editedFields.length > 0,
    editedFields: [...state.editedFields],
    history: [...state.history],
    mode: state.mode,
    lang: state.lang,
    segments: state.segments.map(s => ({ text: s.text, confidence: s.confidence, t: s.t })),
  };
}

// ─── localStorage persistence helpers ─────────────────────────────────────────

/** Load visit log from localStorage. Silently returns [] on SSR / parse error. */
export function loadVisitLog(storage) {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store) return [];
  try {
    const raw = store.getItem(VISIT_LOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Persist an entry to the visit log (prepend; sort by risk in the UI). */
export function appendToVisitLog(entry, storage) {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store || !entry) return false;
  try {
    const existing = loadVisitLog(store);
    // De-duplicate by id; newest wins
    const withoutDup = existing.filter(v => v.id !== entry.id);
    store.setItem(VISIT_LOG_KEY, JSON.stringify([entry, ...withoutDup]));
    return true;
  } catch {
    return false;
  }
}

/** Remove all visits from the log (clear log button, BRIEF §9). */
export function clearVisitLog(storage) {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store) return false;
  try {
    store.removeItem(VISIT_LOG_KEY);
    return true;
  } catch {
    return false;
  }
}

/** Seed the visit log with sample records on first load (BRIEF §9). */
export function seedVisitLogIfNeeded(seedVisits = [], storage) {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store) return false;
  try {
    if (store.getItem(VISIT_SEEDED_KEY)) return false;
    const existing = loadVisitLog(store);
    if (existing.length > 0) {
      store.setItem(VISIT_SEEDED_KEY, '1');
      return false;
    }
    store.setItem(VISIT_LOG_KEY, JSON.stringify(seedVisits));
    store.setItem(VISIT_SEEDED_KEY, '1');
    return true;
  } catch {
    return false;
  }
}

// ─── Reducer ──────────────────────────────────────────────────────────────────

/**
 * Pure deterministic reducer for the ANC visit state machine.
 * @param {object} state - current machine state (from `createInitialState`)
 * @param {object} action - `{ type, payload? }`
 * @returns {object} next state
 */
export function visitReducer(state, action) {
  const { type, payload = {} } = action;

  switch (type) {

    // ── START_VISIT: IDLE → CONSENT ────────────────────────────────────────
    case VISIT_ACTIONS.START_VISIT: {
      const lang = payload.lang ?? state.lang;
      const mode = payload.mode ?? state.mode;
      const prefill = payload.prefillPatient ?? state.prefillPatient ?? null;

      const freshVisit = {
        ...emptyVisit(),
        ...(prefill ? { patientName: prefill.patientName, gestationMonth: prefill.gestationMonth } : {}),
      };

      return {
        ...createInitialState({ lang, mode, prefillPatient: prefill }),
        visit: freshVisit,
        phase: VISIT_STATES.CONSENT,
        lang,
        mode,
        prefillPatient: prefill,
        startedAt: Date.now(),
        consentScript: CONSENT_SCRIPTS[lang] ?? CONSENT_SCRIPTS.hi,
      };
    }

    // ── CONSENT_ACCEPT: CONSENT → VISIT_LISTENING ──────────────────────────
    case VISIT_ACTIONS.CONSENT_ACCEPT: {
      if (state.phase !== VISIT_STATES.CONSENT) return state;
      // Allow if spoken "haan/ho" or if payload.spoken is falsy (button tap)
      const spoken = payload.text;
      if (spoken && !isConsentAcceptance(spoken)) {
        // Unclear response; stay in CONSENT for one more try
        return { ...state, errorMessage: null };
      }
      return {
        ...state,
        phase: VISIT_STATES.VISIT_LISTENING,
        errorMessage: null,
        segments: [],
        visit: { ...state.visit },
      };
    }

    // ── CONSENT_REFUSE: CONSENT → IDLE (manual form) ───────────────────────
    case VISIT_ACTIONS.CONSENT_REFUSE: {
      if (state.phase !== VISIT_STATES.CONSENT) return state;
      return {
        ...createInitialState({ lang: state.lang, mode: state.mode }),
        phase: VISIT_STATES.IDLE,
        errorMessage: 'consent_refused',  // triggers manual form banner in UI
      };
    }

    // ── ADD_SEGMENT: accumulate a final ASR segment during VISIT_LISTENING ─
    case VISIT_ACTIONS.ADD_SEGMENT: {
      if (state.phase !== VISIT_STATES.VISIT_LISTENING &&
          state.phase !== VISIT_STATES.AWAITING_MISSING_VITAL) {
        return state;
      }

      const seg = {
        text: String(payload.text || '').trim(),
        confidence: payload.confidence ?? null,
        t: payload.t ?? Date.now(),
      };
      if (!seg.text) return state;

      return {
        ...state,
        segments: [...state.segments, seg],
      };
    }

    // ── SUBMIT_TYPED: same as ADD_SEGMENT but from text input ──────────────
    case VISIT_ACTIONS.SUBMIT_TYPED: {
      if (state.phase !== VISIT_STATES.VISIT_LISTENING &&
          state.phase !== VISIT_STATES.AWAITING_MISSING_VITAL &&
          state.phase !== VISIT_STATES.CONFIRMING) {
        return state;
      }
      const seg = {
        text: String(payload.text || '').trim(),
        confidence: null,
        t: Date.now(),
        typed: true,
      };
      if (!seg.text) return state;
      return {
        ...state,
        segments: [...state.segments, seg],
      };
    }

    // ── END_VISIT: VISIT_LISTENING → PROCESSING ────────────────────────────
    case VISIT_ACTIONS.END_VISIT: {
      if (state.phase !== VISIT_STATES.VISIT_LISTENING) return state;
      return visitReducer({ ...state, phase: VISIT_STATES.PROCESSING }, {
        type: VISIT_ACTIONS._PROCESS,
        payload: {},
      });
    }

    // ── Internal PROCESS: parse segments → validate → CONFIRMING / re-ask ──
    case VISIT_ACTIONS._PROCESS: {
      // Parse all accumulated segments through the conversation dialogue pipeline
      const dialogueResult = processDialogue(state.segments);
      const { visit: parsedVisit, history: dialogueHistory } = dialogueResult;

      // Merge parsed entities into existing visit state (overwrite only for explicit corrections)
      const { visit: mergedVisitRaw, historyEntries } = mergeExtracted(
        state.visit,
        parsedVisit,
        true /* overwrite — END_VISIT is a fresh parse over all segments */
      );

      // Null out any fields the ASHA explicitly skipped so they pass validation
      const skipped = new Set(state.skippedFields || []);
      const mergedVisit = { ...mergedVisitRaw };
      if (skipped.has('hemoglobin')) mergedVisit.hemoglobin = null;
      if (skipped.has('bp')) { mergedVisit.systolicBP = null; mergedVisit.diastolicBP = null; }
      if (skipped.has('gestationMonth')) mergedVisit.gestationMonth = null;

      const allHistory = [...state.history, ...dialogueHistory, ...historyEntries];

      // Check for low-confidence vitals needing spoken confirmation (BRIEF §3.1)
      // Look for the first segment that had confidence < 0.75 and contributed a BP
      let lowConfirmPending = null;
      if (!state.bpConfidenceConfirmed && mergedVisit.systolicBP != null && mergedVisit.diastolicBP != null) {
        for (const seg of state.segments) {
          if (typeof seg.confidence === 'number' &&
              seg.confidence > 0 &&
              seg.confidence < LOW_CONFIDENCE_THRESHOLD) {
            const parsed = parseTranscript(seg.text);
            if (parsed.systolicBP != null && parsed.diastolicBP != null) {
              const lang = state.lang;
              const prompt = REASK_SCRIPTS.confirmBp(
                mergedVisit.systolicBP,
                mergedVisit.diastolicBP,
                lang
              );
              lowConfirmPending = {
                field: 'bp',
                value: `${mergedVisit.systolicBP}/${mergedVisit.diastolicBP}`,
                confidence: seg.confidence,
                prompt,
                prompts: {
                  hi: REASK_SCRIPTS.confirmBp(mergedVisit.systolicBP, mergedVisit.diastolicBP, 'hi'),
                  mr: REASK_SCRIPTS.confirmBp(mergedVisit.systolicBP, mergedVisit.diastolicBP, 'mr'),
                },
              };
              break;
            }
          }
        }
      }

      if (lowConfirmPending) {
        return {
          ...state,
          phase: VISIT_STATES.AWAITING_CONFIRM_NUMBER,
          visit: mergedVisit,
          history: allHistory,
          lowConfirmPending,
          errorMessage: null,
        };
      }

      // Validate visit data for missing / implausible fields
      const validation = validateVisit(mergedVisit, { lang: state.lang });

      if (validation.needsReask) {
        const reask = validation.nextReask;
        const retries = state.reaskRetries[reask.field] ?? 0;

        if (retries >= MAX_REASK_RETRIES) {
          // Max retries exhausted → MANUAL_ENTRY for that field
          return {
            ...state,
            phase: VISIT_STATES.MANUAL_ENTRY,
            visit: validation.sanitized,
            history: allHistory,
            pendingReask: { ...reask, retries },
            errorMessage: null,
          };
        }

        return {
          ...state,
          phase: VISIT_STATES.AWAITING_MISSING_VITAL,
          visit: validation.sanitized,
          history: allHistory,
          pendingReask: {
            ...reask,
            retries,
            prompt: reask.prompt,
          },
          reaskRetries: { ...state.reaskRetries, [reask.field]: retries },
          errorMessage: null,
        };
      }

      // All vitals valid — move to spoken read-back / confirm card
      const summaryText = buildSummaryText(mergedVisit, state.lang);
      return {
        ...state,
        phase: VISIT_STATES.CONFIRMING,
        visit: mergedVisit,
        history: allHistory,
        summaryText,
        pendingReask: null,
        lowConfirmPending: null,
        errorMessage: null,
      };
    }

    // ── CONFIRM_NUMBER: AWAITING_CONFIRM_NUMBER → PROCESSING (keep value) ──
    case VISIT_ACTIONS.CONFIRM_NUMBER: {
      if (state.phase !== VISIT_STATES.AWAITING_CONFIRM_NUMBER) return state;
      // User confirmed the low-confidence value is correct — accept it and validate.
      // Set bpConfidenceConfirmed so _PROCESS won't re-trigger AWAITING_CONFIRM_NUMBER.
      return visitReducer(
        { ...state, phase: VISIT_STATES.PROCESSING, lowConfirmPending: null, bpConfidenceConfirmed: true },
        { type: VISIT_ACTIONS._PROCESS, payload: {} }
      );
    }

    // ── REJECT_NUMBER: AWAITING_CONFIRM_NUMBER → PROCESSING (replace value)─
    case VISIT_ACTIONS.REJECT_NUMBER: {
      if (state.phase !== VISIT_STATES.AWAITING_CONFIRM_NUMBER) return state;
      // User said "no" or gave a corrected number; clear the old BP and re-process
      const correctionText = payload.text || '';
      const correctedVisit = {
        ...state.visit,
        systolicBP: null,
        diastolicBP: null,
      };

      let newSegments = state.segments;
      if (correctionText) {
        // Append correction with confidence 1.0 so it won't re-trigger low-confidence check
        newSegments = [...state.segments, { text: correctionText, confidence: 1.0, t: Date.now() }];
      }

      return visitReducer(
        { ...state, visit: correctedVisit, segments: newSegments, phase: VISIT_STATES.PROCESSING, lowConfirmPending: null, bpConfidenceConfirmed: true },
        { type: VISIT_ACTIONS._PROCESS, payload: {} }
      );
    }

    // ── SUBMIT_REASK_ANSWER: AWAITING_MISSING_VITAL → PROCESSING ───────────
    case VISIT_ACTIONS.SUBMIT_REASK_ANSWER: {
      if (state.phase !== VISIT_STATES.AWAITING_MISSING_VITAL) return state;
      const answerText = String(payload.text || '').trim();
      if (!answerText) return state;

      const field = state.pendingReask?.field ?? 'bp';
      const retries = (state.reaskRetries[field] ?? 0) + 1;

      const answerSeg = {
        text: answerText,
        confidence: payload.confidence ?? null,
        t: Date.now(),
      };

      // Parse only the new answer segment
      const answerParsed = parseTranscript(answerText);
      const { visit: mergedVisit, historyEntries } = mergeExtracted(
        state.visit,
        answerParsed,
        true /* overwrite — explicit correction turn */
      );

      return visitReducer(
        {
          ...state,
          visit: mergedVisit,
          segments: [...state.segments, answerSeg],
          history: [...state.history, ...historyEntries],
          phase: VISIT_STATES.PROCESSING,
          pendingReask: null,
          reaskRetries: { ...state.reaskRetries, [field]: retries },
        },
        { type: VISIT_ACTIONS._PROCESS, payload: {} }
      );
    }

    // ── SKIP_REASK: skip optional field (Hb), continue validation ──────────
    case VISIT_ACTIONS.SKIP_REASK: {
      if (state.phase !== VISIT_STATES.AWAITING_MISSING_VITAL) return state;
      const skippedField = state.pendingReask?.field;
      // Clear the skipped field value from the visit so validation sees it as null (optional-OK)
      const clearedVisit = { ...state.visit };
      if (skippedField === 'hemoglobin') clearedVisit.hemoglobin = null;
      if (skippedField === 'bp') { clearedVisit.systolicBP = null; clearedVisit.diastolicBP = null; }
      if (skippedField === 'gestationMonth') clearedVisit.gestationMonth = null;
      const newSkippedFields = [...(state.skippedFields || [])];
      if (skippedField && !newSkippedFields.includes(skippedField)) {
        newSkippedFields.push(skippedField);
      }
      return visitReducer(
        {
          ...state,
          visit: clearedVisit,
          phase: VISIT_STATES.PROCESSING,
          pendingReask: null,
          skippedFields: newSkippedFields,
        },
        { type: VISIT_ACTIONS._PROCESS, payload: {} }
      );
    }

    // ── CONFIRM_SAVE: CONFIRMING → TRIAGED ─────────────────────────────────
    case VISIT_ACTIONS.CONFIRM_SAVE: {
      if (state.phase !== VISIT_STATES.CONFIRMING) return state;

      const triageResult = triage(state.visit, { lang: state.lang });
      const nowMs = payload.timestamp ?? Date.now();
      const followUp = computeFollowUpDate(triageResult.level, new Date(nowMs));
      const entry = buildLogEntry(state, triageResult, followUp, nowMs);

      return {
        ...state,
        phase: VISIT_STATES.TRIAGED,
        triageResult,
        savedEntry: entry,
        errorMessage: null,
      };
    }

    // ── REJECT_CONFIRM: CONFIRMING → PROCESSING (voice correction) ─────────
    case VISIT_ACTIONS.REJECT_CONFIRM: {
      if (state.phase !== VISIT_STATES.CONFIRMING) return state;
      const correctionText = String(payload.text || '').trim();
      if (!correctionText) return { ...state, phase: VISIT_STATES.CONFIRMING };

      const correctionSeg = { text: correctionText, confidence: payload.confidence ?? null, t: Date.now() };
      const correctionParsed = parseTranscript(correctionText);
      const { visit: correctedVisit, historyEntries } = mergeExtracted(state.visit, correctionParsed, true);

      return visitReducer(
        {
          ...state,
          visit: correctedVisit,
          segments: [...state.segments, correctionSeg],
          history: [...state.history, ...historyEntries],
          phase: VISIT_STATES.PROCESSING,
        },
        { type: VISIT_ACTIONS._PROCESS, payload: {} }
      );
    }

    // ── SAVE_VISIT: TRIAGED → SAVED (write to localStorage) ────────────────
    case VISIT_ACTIONS.SAVE_VISIT: {
      if (state.phase !== VISIT_STATES.TRIAGED) return state;
      // Actual localStorage write happens outside the reducer (side-effect);
      // but accept an optional `storage` mock for testing via payload
      if (state.savedEntry) {
        const store = payload.storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
        appendToVisitLog(state.savedEntry, store);
      }
      return {
        ...state,
        phase: VISIT_STATES.SAVED,
        errorMessage: null,
      };
    }

    // ── EDIT_FIELD: inline edit on confirm card (BRIEF §7) ─────────────────
    case VISIT_ACTIONS.EDIT_FIELD: {
      const { field, value } = payload;
      if (!field) return state;

      const updated = { ...state.visit };
      const editRecord = { field, value, editedAt: Date.now(), source: 'asha_edit' };

      if (field === 'bp') {
        const parts = String(value || '').split('/');
        const sys = Number(parts[0]);
        const dia = Number(parts[1]);
        if (Number.isFinite(sys) && Number.isFinite(dia)) {
          updated.systolicBP = sys;
          updated.diastolicBP = dia;
        }
      } else if (field === 'gestationMonth') {
        const v = Number(value);
        if (Number.isFinite(v) && v >= 1 && v <= 9) updated.gestationMonth = v;
      } else if (field === 'hemoglobin') {
        const v = Number(value);
        if (Number.isFinite(v) && v > 0) updated.hemoglobin = v;
      } else if (field === 'patientName') {
        updated.patientName = String(value || '').trim() || null;
      } else if (field === 'symptoms') {
        if (Array.isArray(value)) updated.symptoms = value;
      }

      const prevEdits = state.editedFields.filter(e => e.field !== field);
      const updatedSummary = buildSummaryText(updated, state.lang);

      return {
        ...state,
        visit: updated,
        editedFields: [...prevEdits, editRecord],
        summaryText: updatedSummary,
      };
    }

    // ── SWITCH_MODE: toggle quick ↔ conversation without losing data ────────
    case VISIT_ACTIONS.SWITCH_MODE: {
      const targetMode =
        payload.mode ??
        (state.mode === VISIT_MODES.QUICK ? VISIT_MODES.CONVERSATION : VISIT_MODES.QUICK);
      return {
        ...state,
        mode: targetMode,
      };
    }

    // ── SET_LANG: switch hi/mr, update TTS scripts ─────────────────────────
    case VISIT_ACTIONS.SET_LANG: {
      const lang = payload.lang === 'mr' ? 'mr' : 'hi';
      return { ...state, lang };
    }

    // ── RETRY: ERROR → previousPhase ──────────────────────────────────────
    case VISIT_ACTIONS.RETRY: {
      if (state.phase !== VISIT_STATES.ERROR) return state;
      return {
        ...state,
        phase: state.previousPhase ?? VISIT_STATES.IDLE,
        errorMessage: null,
        previousPhase: null,
      };
    }

    // ── RESET: any → IDLE (new visit) ─────────────────────────────────────
    case VISIT_ACTIONS.RESET: {
      return {
        ...createInitialState({ lang: state.lang, mode: state.mode }),
        phase: VISIT_STATES.IDLE,
      };
    }

    // ── ERROR: any → ERROR ─────────────────────────────────────────────────
    case VISIT_ACTIONS._ERROR: {
      return {
        ...state,
        phase: VISIT_STATES.ERROR,
        previousPhase: state.phase,
        errorMessage: payload.message ?? 'An error occurred',
        errorRecoverable: payload.recoverable ?? true,
      };
    }

    default:
      return state;
  }
}

// ─── Utility ──────────────────────────────────────────────────────────────────

function buildSummaryText(visit, lang = 'hi') {
  const name = visit.patientName || (lang === 'mr' ? 'रुग्ण' : 'मरीज़');
  const month =
    visit.gestationMonth != null
      ? lang === 'mr'
        ? `${visit.gestationMonth}वा महिना`
        : `${visit.gestationMonth}वां महीना`
      : lang === 'mr' ? 'महिना नोंदवला नाही' : 'महीना दर्ज नहीं';
  const bp =
    visit.systolicBP != null && visit.diastolicBP != null
      ? `${visit.systolicBP}/${visit.diastolicBP}`
      : lang === 'mr' ? 'नोंदवले नाही' : 'दर्ज नहीं';
  const hb =
    visit.hemoglobin != null
      ? String(visit.hemoglobin)
      : lang === 'mr' ? 'नोंदवले नाही' : 'दर्ज नहीं';
  const syms =
    visit.symptoms.length > 0
      ? visit.symptoms.join(', ')
      : lang === 'mr' ? 'कोणतीही लक्षणे नाहीत' : 'कोई लक्षण नहीं';

  return lang === 'mr'
    ? `${name}, ${month}, बीपी ${bp}, हिमोग्लोबिन ${hb}, लक्षणे: ${syms}.`
    : `${name}, ${month}, बीपी ${bp}, हीमोग्लोबिन ${hb}, लक्षण: ${syms}.`;
}

/**
 * Convenience: dispatch END_VISIT from a voice segment list.
 * Returns the next state after processing all segments.
 */
export function processVisitSegments(initialState, segments) {
  let state = initialState;
  for (const seg of segments) {
    state = visitReducer(state, { type: VISIT_ACTIONS.ADD_SEGMENT, payload: seg });
  }
  return visitReducer(state, { type: VISIT_ACTIONS.END_VISIT });
}

export default visitReducer;
