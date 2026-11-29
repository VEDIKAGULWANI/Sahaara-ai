/**
 * Unit tests for src/state/visitMachine.js (BRIEF §12 / §7).
 *
 * Coverage:
 *  - Full state transition lifecycle (IDLE → CONSENT → VISIT_LISTENING → … → SAVED)
 *  - Quick Dictation mode vs Guided Conversation mode
 *  - Consent accept and refuse flows
 *  - Low-confidence BP confirmation (AWAITING_CONFIRM_NUMBER)
 *  - Missing BP re-ask loop including 2-retry limit → MANUAL_ENTRY
 *  - Missing gestationMonth re-ask (BP asked first per BRIEF §7)
 *  - Implausible value (150/950) triggers re-ask, NOT triage
 *  - REJECT_CONFIRM inline voice correction on confirm card
 *  - EDIT_FIELD inline edits marked "edited by ASHA"
 *  - Mode switching (quick ↔ conversation) without losing collected data
 *  - RESET clears all state
 *  - SAVE_VISIT persists to localStorage (using in-memory mock)
 *  - Negated bleeding does NOT trigger CRITICAL risk
 *  - Full HIGH-risk pre-eclampsia visit end-to-end
 *  - buildSummaryText via CONFIRMING state
 *  - processVisitSegments helper
 *  - localStorage helpers: loadVisitLog, appendToVisitLog, clearVisitLog, seedVisitLogIfNeeded
 */

import { beforeEach, describe, expect, it } from 'vitest';
import {
  VISIT_ACTIONS,
  VISIT_MODES,
  VISIT_STATES,
  VISIT_LOG_KEY,
  VISIT_SEEDED_KEY,
  MAX_REASK_RETRIES,
  LOW_CONFIDENCE_THRESHOLD,
  appendToVisitLog,
  clearVisitLog,
  createInitialState,
  loadVisitLog,
  processVisitSegments,
  seedVisitLogIfNeeded,
  visitReducer,
} from '../state/visitMachine.js';

// ─── In-memory localStorage mock ─────────────────────────────────────────────

function createMockStorage() {
  const store = new Map();
  return {
    getItem(key) { return store.has(key) ? store.get(key) : null; },
    setItem(key, val) { store.set(key, String(val)); },
    removeItem(key) { store.delete(key); },
    clear() { store.clear(); },
    get _store() { return store; },
  };
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function dispatch(state, type, payload = {}) {
  return visitReducer(state, { type, payload });
}

function startVisit(lang = 'hi', mode = VISIT_MODES.QUICK) {
  const state = createInitialState({ lang, mode });
  return dispatch(state, VISIT_ACTIONS.START_VISIT, { lang, mode });
}

function acceptConsent(state) {
  return dispatch(state, VISIT_ACTIONS.CONSENT_ACCEPT, { text: 'हाँ' });
}

function addSegments(state, segments) {
  let s = state;
  for (const seg of segments) {
    s = dispatch(s, VISIT_ACTIONS.ADD_SEGMENT, seg);
  }
  return s;
}

function endVisit(state) {
  return dispatch(state, VISIT_ACTIONS.END_VISIT);
}

function confirmSave(state, timestamp) {
  return dispatch(state, VISIT_ACTIONS.CONFIRM_SAVE, { timestamp: timestamp ?? Date.now() });
}

// ─── Full visit lifecycle ─────────────────────────────────────────────────────

describe('visitReducer — initial state and RESET', () => {
  it('creates a correct initial state', () => {
    const state = createInitialState({ lang: 'hi', mode: VISIT_MODES.QUICK });
    expect(state.phase).toBe(VISIT_STATES.IDLE);
    expect(state.lang).toBe('hi');
    expect(state.mode).toBe(VISIT_MODES.QUICK);
    expect(state.visit.systolicBP).toBeNull();
    expect(state.segments).toEqual([]);
    expect(state.pendingReask).toBeNull();
    expect(state.triageResult).toBeNull();
  });

  it('RESET returns to IDLE and clears all clinical data', () => {
    let state = startVisit('hi');
    state = acceptConsent(state);
    state = addSegments(state, [
      { text: 'सुनीता पाटिल आठवां महीना बीपी 150 बाय 95', confidence: 0.9 },
    ]);
    state = endVisit(state);

    state = dispatch(state, VISIT_ACTIONS.RESET);
    expect(state.phase).toBe(VISIT_STATES.IDLE);
    expect(state.visit.patientName).toBeNull();
    expect(state.visit.systolicBP).toBeNull();
    expect(state.segments).toEqual([]);
    expect(state.triageResult).toBeNull();
  });
});

describe('visitReducer — consent flow (BRIEF §7)', () => {
  it('START_VISIT transitions IDLE → CONSENT and sets consentScript', () => {
    const state = startVisit('hi');
    expect(state.phase).toBe(VISIT_STATES.CONSENT);
    expect(state.consentScript).toContain('सहारा एआई');
  });

  it('START_VISIT with lang mr uses Marathi consent script', () => {
    const state = startVisit('mr');
    expect(state.phase).toBe(VISIT_STATES.CONSENT);
    expect(state.consentScript).toContain('सहारा एआय');
    expect(state.lang).toBe('mr');
  });

  it('CONSENT_ACCEPT with haan transitions → VISIT_LISTENING', () => {
    let state = startVisit('hi');
    state = dispatch(state, VISIT_ACTIONS.CONSENT_ACCEPT, { text: 'हाँ' });
    expect(state.phase).toBe(VISIT_STATES.VISIT_LISTENING);
  });

  it('CONSENT_ACCEPT with ho (Marathi) transitions → VISIT_LISTENING', () => {
    let state = startVisit('mr');
    state = dispatch(state, VISIT_ACTIONS.CONSENT_ACCEPT, { text: 'हो' });
    expect(state.phase).toBe(VISIT_STATES.VISIT_LISTENING);
  });

  it('CONSENT_ACCEPT with no text (button tap) transitions → VISIT_LISTENING', () => {
    let state = startVisit('hi');
    state = dispatch(state, VISIT_ACTIONS.CONSENT_ACCEPT, {});
    expect(state.phase).toBe(VISIT_STATES.VISIT_LISTENING);
  });

  it('CONSENT_REFUSE transitions → IDLE with errorMessage consent_refused', () => {
    let state = startVisit('hi');
    state = dispatch(state, VISIT_ACTIONS.CONSENT_REFUSE);
    expect(state.phase).toBe(VISIT_STATES.IDLE);
    expect(state.errorMessage).toBe('consent_refused');
  });
});

describe('visitReducer — normal complete visit (Quick mode)', () => {
  it('processes a valid Hindi visit end-to-end → CONFIRMING with correct fields', () => {
    let state = startVisit('hi', VISIT_MODES.QUICK);
    state = acceptConsent(state);
    expect(state.phase).toBe(VISIT_STATES.VISIT_LISTENING);

    state = addSegments(state, [
      { text: 'रेखा जाधव छठा महीना', confidence: 0.93 },
      { text: 'बीपी ११२ बाय ७४ है', confidence: 0.91 },
      { text: 'हीमोग्लोबिन ग्यारह पॉइंट चार ग्राम', confidence: 0.9 },
      { text: 'सूजन नहीं है चक्कर नहीं', confidence: 0.88 },
    ]);
    expect(state.segments).toHaveLength(4);

    state = endVisit(state);
    expect(state.phase).toBe(VISIT_STATES.CONFIRMING);
    expect(state.visit.gestationMonth).toBe(6);
    expect(state.visit.systolicBP).toBe(112);
    expect(state.visit.diastolicBP).toBe(74);
    expect(state.visit.hemoglobin).toBe(11.4);
    expect(state.visit.negated).toEqual(expect.arrayContaining(['edema', 'dizziness']));
    expect(state.summaryText).toContain('112/74');
  });

  it('CONFIRMING → TRIAGED on CONFIRM_SAVE with correct risk and follow-up', () => {
    let state = startVisit('hi');
    state = acceptConsent(state);
    state = addSegments(state, [
      { text: 'सुनीता पाटिल आठवां महीना', confidence: 0.93 },
      { text: 'बीपी 150 बाय 95 है', confidence: 0.9 },
      { text: 'पैरों में सूजन है', confidence: 0.88 },
    ]);
    state = endVisit(state);
    expect(state.phase).toBe(VISIT_STATES.CONFIRMING);

    const ts = new Date('2026-11-29T12:00:00Z').getTime();
    state = confirmSave(state, ts);

    expect(state.phase).toBe(VISIT_STATES.TRIAGED);
    expect(state.triageResult).not.toBeNull();
    expect(state.triageResult.level).toBe('HIGH');
    expect(state.savedEntry).not.toBeNull();
    expect(state.savedEntry.patientName).toBe('सुनीता पाटिल');
    expect(state.savedEntry.followUpDays).toBe(15);
    expect(state.savedEntry.nextFollowUpDate).toBe('2026-12-14');
  });

  it('TRIAGED → SAVED on SAVE_VISIT with mock localStorage', () => {
    const mockStorage = createMockStorage();
    let state = startVisit('hi');
    state = acceptConsent(state);
    state = addSegments(state, [
      { text: 'रेखा छठा महीना बीपी 112 बाय 74', confidence: 0.93 },
    ]);
    state = endVisit(state);
    state = confirmSave(state);
    expect(state.phase).toBe(VISIT_STATES.TRIAGED);

    state = dispatch(state, VISIT_ACTIONS.SAVE_VISIT, { storage: mockStorage });
    expect(state.phase).toBe(VISIT_STATES.SAVED);

    const log = loadVisitLog(mockStorage);
    expect(log).toHaveLength(1);
    expect(log[0].patientName).toBe('रेखा');
    expect(log[0].riskLevel).toBeTruthy();
  });
});

describe('visitReducer — high-risk pre-eclampsia end-to-end', () => {
  it('pre-eclampsia visit with edema+dizziness correctly triages as HIGH', () => {
    let state = startVisit('hi');
    state = acceptConsent(state);
    state = addSegments(state, [
      { text: 'सुनीता पाटिल आठवां महीना', confidence: 0.92 },
      { text: 'बीपी 150 बाय 95 है', confidence: 0.91 },
      { text: 'पैरों में सूजन और चक्कर है', confidence: 0.89 },
      { text: 'खून नहीं आ रहा', confidence: 0.95 },
    ]);
    state = endVisit(state);
    state = confirmSave(state);

    expect(state.triageResult.level).toBe('HIGH');
    expect(state.triageResult.matchedRules).toEqual(
      expect.arrayContaining(['BP_HIGH', 'EDEMA_WITH_NEURO_SYMPTOMS'])
    );
    expect(state.savedEntry.symptoms).toContain('edema');
    expect(state.savedEntry.negated).toContain('bleeding');
  });

  it('negated bleeding does NOT trigger CRITICAL', () => {
    let state = startVisit('hi');
    state = acceptConsent(state);
    state = addSegments(state, [
      { text: 'रेखा सातवां महीना बीपी 110 बाय 70', confidence: 0.9 },
      { text: 'खून नहीं आ रहा', confidence: 0.94 },
    ]);
    state = endVisit(state);
    state = confirmSave(state);

    expect(state.triageResult.level).toBe('LOW');
    expect(state.triageResult.matchedRules).not.toContain('VAGINAL_BLEEDING');
    expect(state.savedEntry.negated).toContain('bleeding');
  });
});

describe('visitReducer — low-confidence number confirmation (BRIEF §3.1)', () => {
  it('BP with confidence 0.6 enters AWAITING_CONFIRM_NUMBER with spoken prompt', () => {
    let state = startVisit('hi');
    state = acceptConsent(state);
    state = addSegments(state, [
      { text: 'सुनीता आठवां महीना', confidence: 0.92 },
      { text: 'बीपी 140 बाय 90 है', confidence: 0.6 },
    ]);
    state = endVisit(state);

    expect(state.phase).toBe(VISIT_STATES.AWAITING_CONFIRM_NUMBER);
    expect(state.lowConfirmPending).not.toBeNull();
    expect(state.lowConfirmPending.field).toBe('bp');
    expect(state.lowConfirmPending.prompt).toContain('140');
    expect(state.lowConfirmPending.confidence).toBeLessThan(LOW_CONFIDENCE_THRESHOLD);
  });

  it('CONFIRM_NUMBER keeps the low-confidence value and continues processing', () => {
    let state = startVisit('hi');
    state = acceptConsent(state);
    state = addSegments(state, [
      { text: 'सुनीता आठवां महीना', confidence: 0.93 },
      { text: 'बीपी 140 बाय 90 है', confidence: 0.6 },
    ]);
    state = endVisit(state);
    expect(state.phase).toBe(VISIT_STATES.AWAITING_CONFIRM_NUMBER);

    state = dispatch(state, VISIT_ACTIONS.CONFIRM_NUMBER);
    // Should advance past AWAITING_CONFIRM_NUMBER to CONFIRMING (vitals valid)
    expect(state.phase).toBe(VISIT_STATES.CONFIRMING);
    expect(state.visit.systolicBP).toBe(140);
    expect(state.visit.diastolicBP).toBe(90);
    expect(state.lowConfirmPending).toBeNull();
  });

  it('REJECT_NUMBER clears BP and allows correction via new segment text', () => {
    let state = startVisit('hi');
    state = acceptConsent(state);
    state = addSegments(state, [
      { text: 'मीरा आठवां महीना', confidence: 0.93 },
      { text: 'बीपी 140 बाय 90 है', confidence: 0.6 },
    ]);
    state = endVisit(state);
    expect(state.phase).toBe(VISIT_STATES.AWAITING_CONFIRM_NUMBER);

    state = dispatch(state, VISIT_ACTIONS.REJECT_NUMBER, { text: 'बीपी 150 बाय 95 है' });
    // Should re-process with corrected BP; vitals valid → CONFIRMING
    expect(state.phase).toBe(VISIT_STATES.CONFIRMING);
    expect(state.visit.systolicBP).toBe(150);
    expect(state.visit.diastolicBP).toBe(95);
  });

  it('BP confidence 0 is treated as unknown — does NOT trigger AWAITING_CONFIRM_NUMBER', () => {
    let state = startVisit('hi');
    state = acceptConsent(state);
    state = addSegments(state, [
      { text: 'रेखा सातवां महीना बीपी 112 बाय 74', confidence: 0 },
    ]);
    state = endVisit(state);
    // confidence 0 means unknown per BRIEF §3.1 → no confirm, go straight to CONFIRMING
    expect(state.phase).toBe(VISIT_STATES.CONFIRMING);
  });
});

describe('visitReducer — missing / implausible vital re-ask loop (BRIEF §7)', () => {
  it('implausible BP 150/950 triggers AWAITING_MISSING_VITAL, NOT direct triage', () => {
    let state = startVisit('hi');
    state = acceptConsent(state);
    state = addSegments(state, [
      { text: 'मीरा आठवां महीना', confidence: 0.92 },
      { text: 'बीपी 150 बाय 950 है', confidence: 0.91 },
    ]);
    state = endVisit(state);

    expect(state.phase).toBe(VISIT_STATES.AWAITING_MISSING_VITAL);
    expect(state.pendingReask).not.toBeNull();
    expect(state.pendingReask.field).toBe('bp');
    expect(state.pendingReask.kind).toBe('invalid');
    // sanitized visit should have null BP
    expect(state.visit.systolicBP).toBeNull();
    expect(state.visit.diastolicBP).toBeNull();
  });

  it('SUBMIT_REASK_ANSWER with valid BP advances to CONFIRMING', () => {
    let state = startVisit('hi');
    state = acceptConsent(state);
    state = addSegments(state, [
      { text: 'मीरा आठवां महीना बीपी 150 बाय 950', confidence: 0.91 },
    ]);
    state = endVisit(state);
    expect(state.phase).toBe(VISIT_STATES.AWAITING_MISSING_VITAL);

    state = dispatch(state, VISIT_ACTIONS.SUBMIT_REASK_ANSWER, {
      text: 'बीपी 150 बाय 95 है',
      confidence: 0.93,
    });
    expect(state.phase).toBe(VISIT_STATES.CONFIRMING);
    expect(state.visit.systolicBP).toBe(150);
    expect(state.visit.diastolicBP).toBe(95);
  });

  it('missing BP triggers AWAITING_MISSING_VITAL before missing gestationMonth', () => {
    let state = startVisit('hi');
    state = acceptConsent(state);
    // No BP, no month
    state = addSegments(state, [
      { text: 'रेखा का दौरा हुआ', confidence: 0.88 },
    ]);
    state = endVisit(state);

    expect(state.phase).toBe(VISIT_STATES.AWAITING_MISSING_VITAL);
    // BP is asked first per BRIEF §7
    expect(state.pendingReask.field).toBe('bp');
    expect(state.pendingReask.kind).toBe('missing');
  });

  it('after answering BP, missing gestationMonth triggers another re-ask', () => {
    let state = startVisit('hi');
    state = acceptConsent(state);
    state = addSegments(state, [{ text: 'रेखा', confidence: 0.9 }]);
    state = endVisit(state);
    expect(state.phase).toBe(VISIT_STATES.AWAITING_MISSING_VITAL);
    expect(state.pendingReask.field).toBe('bp');

    // Answer BP
    state = dispatch(state, VISIT_ACTIONS.SUBMIT_REASK_ANSWER, {
      text: 'बीपी 112 बाय 74',
      confidence: 0.92,
    });
    expect(state.phase).toBe(VISIT_STATES.AWAITING_MISSING_VITAL);
    expect(state.pendingReask.field).toBe('gestationMonth');

    // Answer month
    state = dispatch(state, VISIT_ACTIONS.SUBMIT_REASK_ANSWER, {
      text: 'सातवां महीना',
      confidence: 0.91,
    });
    expect(state.phase).toBe(VISIT_STATES.CONFIRMING);
    expect(state.visit.gestationMonth).toBe(7);
  });

  it('exhausting MAX_REASK_RETRIES for a field → MANUAL_ENTRY', () => {
    let state = startVisit('hi');
    state = acceptConsent(state);
    // Provide implausible BP repeatedly
    state = addSegments(state, [
      { text: 'मीरा आठवां महीना बीपी 150 बाय 950', confidence: 0.9 },
    ]);
    state = endVisit(state);
    expect(state.phase).toBe(VISIT_STATES.AWAITING_MISSING_VITAL);

    // Retry 1 — still bad BP
    state = dispatch(state, VISIT_ACTIONS.SUBMIT_REASK_ANSWER, {
      text: 'बीपी 200 बाय 950',
      confidence: 0.9,
    });
    expect(state.phase).toBe(VISIT_STATES.AWAITING_MISSING_VITAL);
    expect(state.reaskRetries.bp).toBe(1);

    // Retry 2 — still bad BP → hits MAX_REASK_RETRIES limit → MANUAL_ENTRY
    state = dispatch(state, VISIT_ACTIONS.SUBMIT_REASK_ANSWER, {
      text: 'बीपी 350 बाय 10',
      confidence: 0.9,
    });
    expect(state.phase).toBe(VISIT_STATES.MANUAL_ENTRY);
    expect(state.reaskRetries.bp).toBeGreaterThanOrEqual(MAX_REASK_RETRIES);
  });

  it('SKIP_REASK on optional field (Hb) skips re-ask and continues', () => {
    // Build a state with valid BP+month but invalid Hb
    let state = startVisit('hi');
    state = acceptConsent(state);
    state = addSegments(state, [
      { text: 'रेखा सातवां महीना बीपी 112 बाय 74 हीमोग्लोबिन 25 ग्राम', confidence: 0.9 },
    ]);
    state = endVisit(state);
    // Invalid Hb (25) → re-ask
    expect(state.phase).toBe(VISIT_STATES.AWAITING_MISSING_VITAL);
    expect(state.pendingReask.field).toBe('hemoglobin');

    state = dispatch(state, VISIT_ACTIONS.SKIP_REASK);
    // Should advance to CONFIRMING (Hb is optional per BRIEF §7)
    expect(state.phase).toBe(VISIT_STATES.CONFIRMING);
  });
});

describe('visitReducer — CONFIRMING voice correction (BRIEF §7)', () => {
  it('REJECT_CONFIRM with corrected BP re-processes and updates CONFIRMING', () => {
    let state = startVisit('hi');
    state = acceptConsent(state);
    state = addSegments(state, [
      { text: 'सुनीता आठवां महीना बीपी 130 बाय 80', confidence: 0.91 },
    ]);
    state = endVisit(state);
    expect(state.phase).toBe(VISIT_STATES.CONFIRMING);
    expect(state.visit.systolicBP).toBe(130);

    state = dispatch(state, VISIT_ACTIONS.REJECT_CONFIRM, {
      text: 'नहीं, बीपी 150 बाय 95 है',
      confidence: 0.93,
    });
    expect(state.phase).toBe(VISIT_STATES.CONFIRMING);
    expect(state.visit.systolicBP).toBe(150);
    expect(state.visit.diastolicBP).toBe(95);
    expect(state.history.some(h => h.field === 'bp' && h.previous === '130/80')).toBe(true);
  });
});

describe('visitReducer — EDIT_FIELD inline edits on confirm card (BRIEF §7)', () => {
  it('EDIT_FIELD updates BP and marks editedFields', () => {
    let state = startVisit('hi');
    state = acceptConsent(state);
    state = addSegments(state, [
      { text: 'रेखा सातवां महीना बीपी 112 बाय 74', confidence: 0.9 },
    ]);
    state = endVisit(state);

    state = dispatch(state, VISIT_ACTIONS.EDIT_FIELD, { field: 'bp', value: '120/78' });
    expect(state.visit.systolicBP).toBe(120);
    expect(state.visit.diastolicBP).toBe(78);
    expect(state.editedFields).toHaveLength(1);
    expect(state.editedFields[0]).toMatchObject({ field: 'bp', value: '120/78', source: 'asha_edit' });
    expect(state.summaryText).toContain('120/78');
  });

  it('EDIT_FIELD updates patientName', () => {
    let state = startVisit('hi');
    state = acceptConsent(state);
    state = addSegments(state, [
      { text: 'रेखा सातवां महीना बीपी 112 बाय 74', confidence: 0.9 },
    ]);
    state = endVisit(state);

    state = dispatch(state, VISIT_ACTIONS.EDIT_FIELD, { field: 'patientName', value: 'रेखा शर्मा' });
    expect(state.visit.patientName).toBe('रेखा शर्मा');
    expect(state.editedFields[0].field).toBe('patientName');
    expect(state.summaryText).toContain('रेखा शर्मा');
  });

  it('EDIT_FIELD second edit to same field replaces the first record', () => {
    let state = startVisit('hi');
    state = acceptConsent(state);
    state = addSegments(state, [
      { text: 'रेखा सातवां महीना बीपी 112 बाय 74', confidence: 0.9 },
    ]);
    state = endVisit(state);

    state = dispatch(state, VISIT_ACTIONS.EDIT_FIELD, { field: 'gestationMonth', value: 7 });
    state = dispatch(state, VISIT_ACTIONS.EDIT_FIELD, { field: 'gestationMonth', value: 8 });
    expect(state.visit.gestationMonth).toBe(8);
    // Should have only 1 record for gestationMonth
    expect(state.editedFields.filter(e => e.field === 'gestationMonth')).toHaveLength(1);
    expect(state.editedFields.find(e => e.field === 'gestationMonth').value).toBe(8);
  });

  it('saved visit log entry carries editedByAsha=true when fields were edited', () => {
    const mockStorage = createMockStorage();
    let state = startVisit('hi');
    state = acceptConsent(state);
    state = addSegments(state, [
      { text: 'रेखा सातवां महीना बीपी 112 बाय 74', confidence: 0.9 },
    ]);
    state = endVisit(state);
    state = dispatch(state, VISIT_ACTIONS.EDIT_FIELD, { field: 'patientName', value: 'रेखा शर्मा' });
    state = confirmSave(state);
    dispatch(state, VISIT_ACTIONS.SAVE_VISIT, { storage: mockStorage });

    const log = loadVisitLog(mockStorage);
    expect(log[0].editedByAsha).toBe(true);
    expect(log[0].editedFields[0].field).toBe('patientName');
  });
});

describe('visitReducer — mode switching (BRIEF §5)', () => {
  it('SWITCH_MODE toggles quick → conversation without losing visit data', () => {
    let state = startVisit('hi', VISIT_MODES.QUICK);
    state = acceptConsent(state);
    state = addSegments(state, [
      { text: 'सुनीता आठवां महीना', confidence: 0.92 },
    ]);
    expect(state.mode).toBe(VISIT_MODES.QUICK);

    state = dispatch(state, VISIT_ACTIONS.SWITCH_MODE, { mode: VISIT_MODES.CONVERSATION });
    expect(state.mode).toBe(VISIT_MODES.CONVERSATION);
    expect(state.visit.gestationMonth).toBeNull(); // not yet ended
    expect(state.segments).toHaveLength(1);        // segments preserved
  });

  it('SWITCH_MODE with no payload toggles between modes', () => {
    let state = createInitialState({ mode: VISIT_MODES.QUICK });
    state = dispatch(state, VISIT_ACTIONS.SWITCH_MODE);
    expect(state.mode).toBe(VISIT_MODES.CONVERSATION);
    state = dispatch(state, VISIT_ACTIONS.SWITCH_MODE);
    expect(state.mode).toBe(VISIT_MODES.QUICK);
  });

  it('prefill patient data from morning queue pre-populates name and month', () => {
    const prefill = { patientName: 'सुनीता देवी', gestationMonth: 8, village: 'Wadgaon' };
    const state = dispatch(
      createInitialState(),
      VISIT_ACTIONS.START_VISIT,
      { lang: 'hi', mode: VISIT_MODES.QUICK, prefillPatient: prefill }
    );
    expect(state.phase).toBe(VISIT_STATES.CONSENT);
    expect(state.visit.patientName).toBe('सुनीता देवी');
    expect(state.visit.gestationMonth).toBe(8);
    expect(state.prefillPatient.village).toBe('Wadgaon');
  });
});

describe('visitReducer — SET_LANG', () => {
  it('SET_LANG switches language mid-visit', () => {
    let state = startVisit('hi');
    expect(state.lang).toBe('hi');
    state = dispatch(state, VISIT_ACTIONS.SET_LANG, { lang: 'mr' });
    expect(state.lang).toBe('mr');
    state = dispatch(state, VISIT_ACTIONS.SET_LANG, { lang: 'hi' });
    expect(state.lang).toBe('hi');
  });
});

describe('visitReducer — processVisitSegments helper', () => {
  it('processVisitSegments applies segments and END_VISIT in one call', () => {
    let state = startVisit('hi');
    state = acceptConsent(state);

    const segments = [
      { text: 'रेखा छठा महीना', confidence: 0.92 },
      { text: 'बीपी 112 बाय 74', confidence: 0.9 },
      { text: 'सूजन नहीं है', confidence: 0.88 },
    ];
    const result = processVisitSegments(state, segments);
    expect(result.phase).toBe(VISIT_STATES.CONFIRMING);
    expect(result.visit.systolicBP).toBe(112);
    expect(result.visit.negated).toContain('edema');
  });
});

describe('visitReducer — Marathi visit (BRIEF §3.1 mr-IN)', () => {
  it('processes Marathi conversation segments with हो/नाही Q&A pairing', () => {
    let state = startVisit('mr', VISIT_MODES.QUICK);
    state = acceptConsent(state);
    state = addSegments(state, [
      { text: 'मनीषा भोसले सातवा महिना', confidence: 0.91 },
      { text: 'बीपी 122 बाय 78 आहे', confidence: 0.9 },
      { text: 'हिमोग्लोबिन साडे सहा ग्रॅम', confidence: 0.88 },
      { text: 'दम लागतो का?', confidence: 0.9 },
      { text: 'हो ताई', confidence: 0.93 },
      { text: 'अंगावरून रक्त जात आहे का?', confidence: 0.91 },
      { text: 'नाही ताई', confidence: 0.95 },
    ]);
    state = endVisit(state);

    // Hb 6.5 is out of range... wait, 6.5 > 3 so valid; expect CONFIRMING
    // actually hemoglobin 6.5 is valid (3-18), but causes HIGH risk
    expect(state.phase).toBe(VISIT_STATES.CONFIRMING);
    expect(state.visit.gestationMonth).toBe(7);
    expect(state.visit.systolicBP).toBe(122);
    expect(state.visit.hemoglobin).toBe(6.5);
    expect(state.visit.symptoms).toContain('breathlessness');
    expect(state.visit.negated).toContain('bleeding');
    expect(state.lang).toBe('mr');

    state = confirmSave(state);
    expect(state.triageResult.level).toBe('HIGH'); // severe anaemia Hb < 7
    expect(state.triageResult.matchedRules).toContain('HB_SEVERE');
  });
});

describe('visitReducer — SAVE_VISIT and localStorage persistence', () => {
  it('SAVE_VISIT writes to mock storage and visit log can be reloaded', () => {
    const mockStorage = createMockStorage();
    let state = startVisit('hi');
    state = acceptConsent(state);
    state = addSegments(state, [
      { text: 'अनीता सातवां महीना बीपी 110 बाय 70', confidence: 0.9 },
    ]);
    state = endVisit(state);
    const ts = Date.now();
    state = confirmSave(state, ts);
    state = dispatch(state, VISIT_ACTIONS.SAVE_VISIT, { storage: mockStorage });

    expect(state.phase).toBe(VISIT_STATES.SAVED);

    const log = loadVisitLog(mockStorage);
    expect(log).toHaveLength(1);
    expect(log[0].patientName).toBe('अनीता');
    expect(log[0].riskLevel).toBe('LOW');
    expect(log[0].followUpDays).toBe(30);
    expect(typeof log[0].nextFollowUpDate).toBe('string');
  });

  it('multiple SAVE_VISIT calls prepend entries; de-duplicates by id', () => {
    const mockStorage = createMockStorage();

    function runVisit(name) {
      let s = startVisit('hi');
      s = acceptConsent(s);
      s = addSegments(s, [{ text: `${name} सातवां महीना बीपी 112 बाय 74`, confidence: 0.9 }]);
      s = endVisit(s);
      s = confirmSave(s, Date.now());
      dispatch(s, VISIT_ACTIONS.SAVE_VISIT, { storage: mockStorage });
    }

    runVisit('रेखा');
    runVisit('सविता');

    const log = loadVisitLog(mockStorage);
    expect(log).toHaveLength(2);
    const names = log.map(e => e.patientName);
    expect(names).toContain('रेखा');
    expect(names).toContain('सविता');
  });
});

describe('localStorage helpers', () => {
  let mockStorage;
  beforeEach(() => { mockStorage = createMockStorage(); });

  it('loadVisitLog returns [] when nothing stored', () => {
    expect(loadVisitLog(mockStorage)).toEqual([]);
  });

  it('appendToVisitLog adds an entry and can be loaded back', () => {
    const entry = { id: 'v1', patientName: 'Test', riskLevel: 'LOW', timestamp: 1000 };
    appendToVisitLog(entry, mockStorage);
    const log = loadVisitLog(mockStorage);
    expect(log).toHaveLength(1);
    expect(log[0].id).toBe('v1');
  });

  it('appendToVisitLog de-duplicates by id — newer overwrites older', () => {
    appendToVisitLog({ id: 'v1', patientName: 'Old', riskLevel: 'LOW', timestamp: 1000 }, mockStorage);
    appendToVisitLog({ id: 'v1', patientName: 'New', riskLevel: 'HIGH', timestamp: 2000 }, mockStorage);
    const log = loadVisitLog(mockStorage);
    expect(log).toHaveLength(1);
    expect(log[0].patientName).toBe('New');
  });

  it('clearVisitLog removes all entries', () => {
    appendToVisitLog({ id: 'v1', patientName: 'Test', timestamp: 1 }, mockStorage);
    clearVisitLog(mockStorage);
    expect(loadVisitLog(mockStorage)).toEqual([]);
  });

  it('seedVisitLogIfNeeded seeds on first load and skips on subsequent calls', () => {
    const seeds = [
      { id: 's1', patientName: 'Seed Patient A', riskLevel: 'HIGH', timestamp: 100 },
      { id: 's2', patientName: 'Seed Patient B', riskLevel: 'LOW', timestamp: 200 },
    ];

    const wasSeeded = seedVisitLogIfNeeded(seeds, mockStorage);
    expect(wasSeeded).toBe(true);

    const log = loadVisitLog(mockStorage);
    expect(log).toHaveLength(2);

    const secondCall = seedVisitLogIfNeeded(seeds, mockStorage);
    expect(secondCall).toBe(false);
    expect(loadVisitLog(mockStorage)).toHaveLength(2);
  });

  it('seedVisitLogIfNeeded does not overwrite existing visits', () => {
    appendToVisitLog({ id: 'existing', patientName: 'Already There', riskLevel: 'LOW', timestamp: 1 }, mockStorage);
    const seeds = [{ id: 's1', patientName: 'Seed', riskLevel: 'LOW', timestamp: 100 }];
    seedVisitLogIfNeeded(seeds, mockStorage);
    // Should NOT have seeded since visits already existed
    const log = loadVisitLog(mockStorage);
    expect(log).toHaveLength(1);
    expect(log[0].id).toBe('existing');
  });

  it('loadVisitLog safely handles corrupt JSON', () => {
    mockStorage.setItem(VISIT_LOG_KEY, '{ broken json ][');
    expect(loadVisitLog(mockStorage)).toEqual([]);
  });
});

describe('visitReducer — ADD_SEGMENT and SUBMIT_TYPED', () => {
  it('ADD_SEGMENT accumulates segments during VISIT_LISTENING', () => {
    let state = startVisit('hi');
    state = acceptConsent(state);
    expect(state.segments).toHaveLength(0);

    state = dispatch(state, VISIT_ACTIONS.ADD_SEGMENT, { text: 'पहला सेगमेंट', confidence: 0.9 });
    expect(state.segments).toHaveLength(1);
    state = dispatch(state, VISIT_ACTIONS.ADD_SEGMENT, { text: 'दूसरा सेगमेंट', confidence: 0.88 });
    expect(state.segments).toHaveLength(2);
  });

  it('ADD_SEGMENT ignores empty text', () => {
    let state = startVisit('hi');
    state = acceptConsent(state);
    state = dispatch(state, VISIT_ACTIONS.ADD_SEGMENT, { text: '  ', confidence: 0.9 });
    expect(state.segments).toHaveLength(0);
  });

  it('SUBMIT_TYPED works in VISIT_LISTENING phase', () => {
    let state = startVisit('hi');
    state = acceptConsent(state);
    state = dispatch(state, VISIT_ACTIONS.SUBMIT_TYPED, { text: 'सुनीता सातवां महीना' });
    expect(state.segments).toHaveLength(1);
    expect(state.segments[0].typed).toBe(true);
    expect(state.segments[0].confidence).toBeNull();
  });
});

describe('visitReducer — RETRY from ERROR state', () => {
  it('RETRY transitions ERROR → previousPhase', () => {
    let state = startVisit('hi');
    state = acceptConsent(state);
    // Manually inject error
    state = visitReducer(state, { type: VISIT_ACTIONS._ERROR, payload: { message: 'test error', recoverable: true } });
    expect(state.phase).toBe(VISIT_STATES.ERROR);
    expect(state.errorMessage).toBe('test error');
    expect(state.previousPhase).toBe(VISIT_STATES.VISIT_LISTENING);

    state = dispatch(state, VISIT_ACTIONS.RETRY);
    expect(state.phase).toBe(VISIT_STATES.VISIT_LISTENING);
    expect(state.errorMessage).toBeNull();
  });
});
