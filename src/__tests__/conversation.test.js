import { describe, expect, it } from 'vitest';
import { INTENTS, detectIntent } from '../nlp/intents.js';
import {
  PLAUSIBILITY_BOUNDS,
  validateBP,
  validateHemoglobin,
  validateMonth,
  validateVisit,
} from '../nlp/validate.js';
import {
  CONVERSATION_STEPS,
  advanceConversation,
  createConversationState,
  getCurrentPrompt,
  isQuestion,
  processDialogue,
} from '../nlp/conversation.js';

describe('detectIntent() — voice commands in Hindi, Marathi, and Hinglish', () => {
  it('detects NEXT commands and avoids false positives on clinical phrases', () => {
    expect(detectIntent('aage').intent).toBe(INTENTS.NEXT);
    expect(detectIntent('आगे').intent).toBe(INTENTS.NEXT);
    expect(detectIntent('पुढे').intent).toBe(INTENTS.NEXT);
    expect(detectIntent('आगे बढ़ो').intent).toBe(INTENTS.NEXT);
    expect(detectIntent('पुढे जा').intent).toBe(INTENTS.NEXT);
    expect(detectIntent('आंखों के आगे अंधेरा है').intent).toBeNull();
  });

  it('detects REPEAT commands', () => {
    expect(detectIntent('dobara').intent).toBe(INTENTS.REPEAT);
    expect(detectIntent('दोबारा').intent).toBe(INTENTS.REPEAT);
    expect(detectIntent('पुन्हा सांगा').intent).toBe(INTENTS.REPEAT);
  });

  it('detects SKIP commands', () => {
    expect(detectIntent('chhodo').intent).toBe(INTENTS.SKIP);
    expect(detectIntent('छोड़ो').intent).toBe(INTENTS.SKIP);
    expect(detectIntent('सोडून द्या').intent).toBe(INTENTS.SKIP);
  });

  it('detects BACK commands', () => {
    expect(detectIntent('peeche').intent).toBe(INTENTS.BACK);
    expect(detectIntent('पीछे').intent).toBe(INTENTS.BACK);
    expect(detectIntent('मागे').intent).toBe(INTENTS.BACK);
  });

  it('detects CONFIRM / SAVE commands', () => {
    expect(detectIntent('theek hai').intent).toBe(INTENTS.CONFIRM);
    expect(detectIntent('ठीक है').intent).toBe(INTENTS.CONFIRM);
    expect(detectIntent('सेव्ह करा').intent).toBe(INTENTS.CONFIRM);
    expect(detectIntent('बरोबर आहे').intent).toBe(INTENTS.CONFIRM);
  });

  it('detects RESET commands', () => {
    expect(detectIntent('naya patient').intent).toBe(INTENTS.RESET);
    expect(detectIntent('नया मरीज़').intent).toBe(INTENTS.RESET);
    expect(detectIntent('नवीन पेशंट').intent).toBe(INTENTS.RESET);
  });

  it('detects READ_SUMMARY commands', () => {
    expect(detectIntent('padh ke sunao').intent).toBe(INTENTS.READ_SUMMARY);
    expect(detectIntent('पढ़ के सुनाओ').intent).toBe(INTENTS.READ_SUMMARY);
    expect(detectIntent('वाचून दाखवा').intent).toBe(INTENTS.READ_SUMMARY);
  });

  it('detects MODE_SWITCH commands with targetMode metadata', () => {
    const quick = detectIntent('switch to quick mode');
    expect(quick.intent).toBe(INTENTS.MODE_SWITCH);
    expect(quick.meta.targetMode).toBe('quick');

    const conv = detectIntent('conversation mode');
    expect(conv.intent).toBe(INTENTS.MODE_SWITCH);
    expect(conv.meta.targetMode).toBe('conversation');

    expect(detectIntent('क्विक मोड').meta.targetMode).toBe('quick');
  });
});

describe('validateVisit() & field validators — plausibility and re-ask prompts', () => {
  it('flags implausible BP 150/950 in Hindi and Marathi and strips it from sanitized output', () => {
    const hi = validateVisit(
      { systolicBP: 150, diastolicBP: 950, gestationMonth: 8 },
      { lang: 'hi' }
    );
    expect(hi.valid).toBe(false);
    expect(hi.needsReask).toBe(true);
    expect(hi.invalidFields[0].field).toBe('bp');
    expect(hi.invalidFields[0].reason).toBe('diastolic_out_of_range');
    expect(hi.reaskPrompt).toContain('150');
    expect(hi.reaskPrompt).toContain('950');
    expect(hi.sanitized.systolicBP).toBeNull();
    expect(hi.sanitized.diastolicBP).toBeNull();

    const mr = validateBP(150, 950, 'mr');
    expect(mr.valid).toBe(false);
    expect(mr.reaskPrompt).toContain('ताई');
    expect(mr.reaskPrompt).toContain('950');
  });

  it('rejects inverted BP where diastolic >= systolic', () => {
    const check = validateBP(90, 120, 'hi');
    expect(check.valid).toBe(false);
    expect(check.reason).toBe('diastolic_not_less_than_systolic');
    expect(check.reaskPrompt).toContain('90 by 120');

    const equalCheck = validateBP(110, 110, 'mr');
    expect(equalCheck.valid).toBe(false);
    expect(equalCheck.reason).toBe('diastolic_not_less_than_systolic');
  });

  it('checks systolic/diastolic/Hb/month boundary bounds cleanly', () => {
    expect(validateBP(PLAUSIBILITY_BOUNDS.systolic.min, 40).valid).toBe(true);
    expect(validateBP(69, 40).valid).toBe(false);
    expect(validateBP(251, 90).valid).toBe(false);

    expect(validateHemoglobin(null).valid).toBe(true);
    expect(validateHemoglobin(3.0).valid).toBe(true);
    expect(validateHemoglobin(18.0).valid).toBe(true);
    expect(validateHemoglobin(2.4, 'hi').valid).toBe(false);
    expect(validateHemoglobin(19.5, 'mr').valid).toBe(false);

    expect(validateMonth(1).valid).toBe(true);
    expect(validateMonth(9).valid).toBe(true);
    expect(validateMonth(0, 'hi').valid).toBe(false);
    expect(validateMonth(10, 'mr').valid).toBe(false);
  });

  it('prioritizes missing BP before missing gestationMonth and never blocks on missing Hb', () => {
    const res1 = validateVisit({}, { lang: 'hi' });
    expect(res1.valid).toBe(false);
    expect(res1.missingFields).toEqual(['bp', 'gestationMonth']);
    expect(res1.nextReask.field).toBe('bp');

    const res2 = validateVisit({ systolicBP: 120, diastolicBP: 80 }, { lang: 'mr' });
    expect(res2.valid).toBe(false);
    expect(res2.missingFields).toEqual(['gestationMonth']);
    expect(res2.nextReask.field).toBe('gestationMonth');

    const res3 = validateVisit(
      { systolicBP: 120, diastolicBP: 80, gestationMonth: 7, hemoglobin: null },
      { lang: 'hi' }
    );
    expect(res3.valid).toBe(true);
    expect(res3.needsReask).toBe(false);
  });

  it('triggers low-confidence confirmation when STT confidence is > 0 and < 0.75', () => {
    const low = validateVisit(
      { systolicBP: 140, diastolicBP: 90, gestationMonth: 8 },
      { lang: 'hi', sttConfidence: { bp: 0.6 } }
    );
    expect(low.valid).toBe(true);
    expect(low.needsReask).toBe(true);
    expect(low.nextReask.kind).toBe('low_confidence');
    expect(low.nextReask.prompt).toContain('140');

    // Confidence 0 or undefined is treated as unknown per BRIEF §3.1
    const zero = validateVisit(
      { systolicBP: 140, diastolicBP: 90, gestationMonth: 8 },
      { lang: 'hi', sttConfidence: { bp: 0 } }
    );
    expect(zero.needsReask).toBe(false);
  });
});

describe('processDialogue() — Q&A pairing for ASHA-patient conversations (BRIEF §5.1)', () => {
  it('pairs yes/no symptom questions, denials, extra answer content, Marathi हो/नाही, unanswered, and BP corrections', () => {
    expect(isQuestion('Chakkar aa rahe hain kya?')).toBe(true);
    expect(isQuestion('पायांना सूज आहे का')).toBe(true);
    expect(isQuestion('सूजन है')).toBe(false);

    const dialogue = [
      { text: 'सुनीता पाटिल आठवां महीना', t: 1000 },
      { text: 'Chakkar aa rahe hain kya?', t: 2000 },
      { text: 'Haan, kal se sir dard bhi hai', t: 4500 },
      { text: 'Khoon toh nahi aa raha?', t: 6000 },
      { text: 'Nahi', t: 7500 },
      { text: 'अंधुक दिसतं का?', t: 9000 }, // unanswered (next segment is 15s later)
      { text: 'पायांना सूज आहे का?', t: 25000 },
      { text: 'हो ताई', t: 26500 },
      { text: 'बीपी 130 बाय 80 है', t: 28000 },
      { text: 'अरे नहीं, बीपी 150 बाय 95 है', t: 30000 },
    ];

    const out = processDialogue(dialogue);
    expect(out.visit.patientName).toBe('सुनीता पाटिल');
    expect(out.visit.gestationMonth).toBe(8);
    expect(out.visit.symptoms).toEqual(
      expect.arrayContaining(['dizziness', 'headache', 'edema'])
    );
    expect(out.visit.negated).toContain('bleeding');
    expect(out.unanswered).toContain('blurredVision');
    expect(out.visit.systolicBP).toBe(150);
    expect(out.visit.diastolicBP).toBe(95);
    expect(out.history).toEqual([
      expect.objectContaining({
        field: 'bp',
        previous: '130/80',
        next: '150/95',
      }),
    ]);
  });
});

describe('Guided conversation flow — Hindi & Marathi multi-turn ANC visits', () => {
  it('completes a full multi-turn Devanagari Hindi visit with repeat, re-ask, correction, summary, and confirm', () => {
    let state = createConversationState({ lang: 'hi' });
    expect(getCurrentPrompt(state)).toBe(CONVERSATION_STEPS[0].prompts.hi);

    // Turn 1: Patient name
    state = advanceConversation(state, 'सुनीता देवी');
    expect(state.visit.patientName).toBe('सुनीता देवी');
    expect(CONVERSATION_STEPS[state.stepIndex].id).toBe('gestationMonth');

    // Turn 2: Ask to repeat question -> stays on gestationMonth
    const beforeRepeat = state.stepIndex;
    state = advanceConversation(state, 'दोबारा');
    expect(state.lastAction).toBe('repeat');
    expect(state.stepIndex).toBe(beforeRepeat);

    // Turn 3: Bare ordinal answer for gestation month
    state = advanceConversation(state, 'आठवां');
    expect(state.visit.gestationMonth).toBe(8);
    expect(CONVERSATION_STEPS[state.stepIndex].id).toBe('bp');

    // Turn 4: Implausible BP triggers re-ask without advancing or saving bad value
    state = advanceConversation(state, 'बीपी १५० बाय ९५०');
    expect(state.lastAction).toBe('reask');
    expect(state.pendingReask.field).toBe('bp');
    expect(state.visit.systolicBP).toBeNull();
    expect(getCurrentPrompt(state)).toContain('950');

    // Turn 5: Valid BP clears re-ask and advances to hemoglobin
    state = advanceConversation(state, 'बीपी एक सौ पचास बाय पंचाण्णव');
    expect(state.pendingReask).toBeNull();
    expect(state.visit.systolicBP).toBe(150);
    expect(state.visit.diastolicBP).toBe(95);
    expect(CONVERSATION_STEPS[state.stepIndex].id).toBe('hemoglobin');

    // Turn 6: Skip optional hemoglobin
    state = advanceConversation(state, 'छोड़ो');
    expect(state.skippedSteps).toContain('hemoglobin');
    expect(CONVERSATION_STEPS[state.stepIndex].id).toBe('symptoms');

    // Turn 7: Back to hemoglobin, then provide Hb
    state = advanceConversation(state, 'पीछे');
    expect(CONVERSATION_STEPS[state.stepIndex].id).toBe('hemoglobin');
    state = advanceConversation(state, 'साढ़े आठ ग्राम');
    expect(state.visit.hemoglobin).toBe(8.5);
    expect(CONVERSATION_STEPS[state.stepIndex].id).toBe('symptoms');

    // Turn 8: Report symptoms with a negated one
    state = advanceConversation(state, 'पैरों में सूजन और चक्कर हैं, खून नहीं आ रहा');
    expect(state.visit.symptoms).toEqual(expect.arrayContaining(['edema', 'dizziness']));
    expect(state.visit.negated).toContain('bleeding');
    expect(CONVERSATION_STEPS[state.stepIndex].id).toBe('confirm');

    // Turn 9: Read summary & correct BP on confirm step
    state = advanceConversation(state, 'पढ़ के सुनाओ');
    expect(state.lastAction).toBe('read_summary');
    expect(state.summaryText).toContain('सुनीता देवी');
    expect(state.summaryText).toContain('150/95');

    state = advanceConversation(state, 'बीपी 146 बाय 92 है');
    expect(state.visit.systolicBP).toBe(146);
    expect(state.visit.diastolicBP).toBe(92);
    expect(state.history.some((h) => h.field === 'bp' && h.previous === '150/95')).toBe(true);

    // Turn 10: Confirm and save
    state = advanceConversation(state, 'ठीक है');
    expect(state.status).toBe('confirmed');
    expect(state.lastAction).toBe('confirm');
  });

  it('completes a full multi-turn Devanagari Marathi visit and supports mode switch + reset', () => {
    let state = createConversationState({ lang: 'mr' });
    expect(getCurrentPrompt(state)).toBe(CONVERSATION_STEPS[0].prompts.mr);

    state = advanceConversation(state, 'कविता शिंदे');
    expect(state.visit.patientName).toBe('कविता शिंदे');

    state = advanceConversation(state, 'सातवा');
    expect(state.visit.gestationMonth).toBe(7);

    state = advanceConversation(state, 'रक्तदाब एकशे चाळीस बाय नव्वद');
    expect(state.visit.systolicBP).toBe(140);
    expect(state.visit.diastolicBP).toBe(90);

    // Switch mode mid-visit without losing collected data
    state = advanceConversation(state, 'switch to quick mode');
    expect(state.mode).toBe('quick');
    expect(state.visit.patientName).toBe('कविता शिंदे');

    // Provide Marathi Hb and symptoms
    state = advanceConversation(state, 'साडे सात ग्रॅम');
    expect(state.visit.hemoglobin).toBe(7.5);

    state = advanceConversation(state, 'पायांना सूज आहे, डोकेदुखी नाही');
    expect(state.visit.symptoms).toContain('edema');
    expect(state.visit.negated).toContain('headache');

    // Marathi summary & confirm
    state = advanceConversation(state, 'वाचून दाखवा');
    expect(state.summaryText).toContain('कविता शिंदे');
    expect(state.summaryText).toContain('140/90');

    state = advanceConversation(state, 'सेव्ह करा');
    expect(state.status).toBe('confirmed');

    // Marathi reset for next patient
    state = advanceConversation(state, 'नवीन पेशंट');
    expect(state.lastAction).toBe('reset');
    expect(state.status).toBe('active');
    expect(state.stepIndex).toBe(0);
    expect(state.visit.patientName).toBeNull();
    expect(state.visit.systolicBP).toBeNull();
  });
});
