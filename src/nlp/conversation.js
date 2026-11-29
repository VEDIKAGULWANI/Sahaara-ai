import { INTENTS, detectIntent } from './intents.js';
import { NON_NAME_WORDS, ORDINAL_MONTHS, TRAILING_NON_NAME_WORDS } from './lexicon.js';
import { parseTranscript } from './medicalParser.js';
import { normalize } from './normalize.js';
import { validateBP, validateHemoglobin, validateMonth, validateVisit } from './validate.js';

const B_START = '(?<=^|\\s)';
const B_END = '(?=$|\\s)';

const AFFIRMATION_TOKENS = new Set([
  'haan', 'han', 'ha', 'ji', 'yes', 'ok', 'okay', 'ho', 'hoy', 'barobar',
  'theek', 'thik', 'sahi', 'bilkul',
  'हाँ', 'हां', 'हा', 'जी', 'हो', 'होय', 'बरोबर', 'ठीक', 'सही', 'बिल्कुल',
]);

const DENIAL_TOKENS = new Set([
  'nahi', 'nahin', 'naahi', 'na', 'no', 'nako', 'nope',
  'नहीं', 'नही', 'नाही', 'नाहीं', 'ना', 'नको',
]);

const FILLER_RESPONSE_TOKENS = new Set([
  'didi', 'tai', 'ji', 'bhai', 'hai', 'aahe', 'he', 'ahe',
  'दीदी', 'ताई', 'जी', 'है', 'आहे',
]);

const QUESTION_REGEX = new RegExp(
  `\\?$|${B_START}(?:kya|toh\\s+nahi|to\\s+nahi|kitna|kitne|kaun\\s+sa|kaunsa|क्या|तो\\s+नहीं|तो\\s+नाही|कितना|कितने|कितवा|कौन\\s+सा|कौनसा|आहे\\s+का|होतं\\s+का|येते\\s+का|आला\\s+का|दुखतं\\s+का|चालू\\s+आहे\\s+का)${B_END}|का\\s*\\??$`,
  'i'
);

export const CONVERSATION_STEPS = [
  {
    id: 'patientName',
    field: 'patientName',
    required: false,
    prompts: {
      hi: 'पेशेंट का पूरा नाम क्या है?',
      mr: 'पेशंटचे पूर्ण नाव काय आहे?',
    },
  },
  {
    id: 'gestationMonth',
    field: 'gestationMonth',
    required: true,
    prompts: {
      hi: 'गर्भावस्था का कौन सा महीना चल रहा है?',
      mr: 'गरोदरपणाचा कितवा महिना चालू आहे?',
    },
  },
  {
    id: 'bp',
    field: 'bp',
    required: true,
    prompts: {
      hi: 'बीपी कितना आया है? ऊपर और नीचे का बीपी बताएं।',
      mr: 'बीपी किती आलं आहे? वरचा आणि खालचा बीपी सांगा.',
    },
  },
  {
    id: 'hemoglobin',
    field: 'hemoglobin',
    required: false,
    prompts: {
      hi: 'हीमोग्लोबिन कितना है? न पता हो तो छोड़ो बोलें।',
      mr: 'हिमोग्लोबिन किती आहे? माहीत नसेल तर सोडून द्या म्हणा.',
    },
  },
  {
    id: 'symptoms',
    field: 'symptoms',
    required: false,
    prompts: {
      hi: 'क्या पैरों में सूजन, चक्कर, सिरदर्द, धुंधला दिखना, या खून आने जैसी कोई तकलीफ है?',
      mr: 'पायांना सूज, चक्कर, डोकेदुखी, अंधुक दिसणे किंवा रक्तस्राव असा काही त्रास आहे का?',
    },
  },
  {
    id: 'confirm',
    field: 'confirm',
    required: true,
    prompts: {
      hi: 'सब जानकारी जांच लें। सेव करने के लिए ठीक है या सेव करो बोलें।',
      mr: 'सर्व माहिती तपासा. जतन करण्यासाठी सेव्ह करा किंवा बरोबर आहे म्हणा.',
    },
  },
];

/**
 * Returns true if a segment is phrased as a question (Hindi/Marathi/Hinglish or ends with '?').
 */
export function isQuestion(text) {
  if (!text || typeof text !== 'string') return false;
  const trimmed = text.trim();
  if (trimmed.endsWith('?')) return true;
  const norm = normalize(trimmed);
  return QUESTION_REGEX.test(norm);
}

/**
 * Classifies an answer segment as 'affirmation', 'denial', or null.
 */
export function classifyAnswerPolarity(text) {
  if (!text || typeof text !== 'string') return null;
  const norm = normalize(text);
  if (!norm) return null;

  const tokens = norm.split(/\s+/);
  const first = tokens[0];

  if (DENIAL_TOKENS.has(first)) return 'denial';
  if (AFFIRMATION_TOKENS.has(first)) return 'affirmation';

  // Check if mostly affirmation/denial tokens (e.g. "जी हाँ दीदी", "नाही ताई")
  let affCount = 0;
  let denCount = 0;
  let substantiveCount = 0;
  for (const t of tokens) {
    if (AFFIRMATION_TOKENS.has(t)) affCount++;
    else if (DENIAL_TOKENS.has(t)) denCount++;
    else if (!FILLER_RESPONSE_TOKENS.has(t)) substantiveCount++;
  }

  if (denCount > affCount && substantiveCount === 0) return 'denial';
  if (affCount > denCount && substantiveCount === 0) return 'affirmation';
  return null;
}

/**
 * Merges newly extracted clinical entities into an existing visit object.
 * Keeps history of replaced vitals so read-back can mention corrections.
 */
export function mergeVisitEntities(
  currentVisit = {},
  extracted = {},
  options = {}
) {
  const { overwrite = true, sourceText = '' } = options;
  const next = {
    patientName: currentVisit.patientName ?? null,
    gestationMonth: currentVisit.gestationMonth ?? null,
    gestationWeeks: currentVisit.gestationWeeks ?? null,
    systolicBP: currentVisit.systolicBP ?? null,
    diastolicBP: currentVisit.diastolicBP ?? null,
    hemoglobin: currentVisit.hemoglobin ?? null,
    symptoms: [...(currentVisit.symptoms || [])],
    negated: [...(currentVisit.negated || [])],
  };

  const history = [...(options.history || [])];

  const INTERJECTION_OR_COMMAND = /^(?:अरे|माफ|सॉरी|sorry|arey|ठीक|सेव|सेव्ह|बरोबर|नहीं|नाही|nahi|naahi|no|ok|okay)\b/i;

  if (
    extracted.patientName &&
    (overwrite || !next.patientName) &&
    (extracted.confidence?.name === 'high' ||
      (!next.patientName && !INTERJECTION_OR_COMMAND.test(extracted.patientName)))
  ) {
    if (next.patientName && next.patientName !== extracted.patientName) {
      history.push({
        field: 'patientName',
        previous: next.patientName,
        next: extracted.patientName,
        text: sourceText,
      });
    }
    next.patientName = extracted.patientName;
  }

  if (extracted.gestationWeeks != null && (overwrite || next.gestationWeeks == null)) {
    next.gestationWeeks = extracted.gestationWeeks;
  }

  if (extracted.gestationMonth != null && (overwrite || next.gestationMonth == null)) {
    if (
      next.gestationMonth != null &&
      next.gestationMonth !== extracted.gestationMonth
    ) {
      history.push({
        field: 'gestationMonth',
        previous: next.gestationMonth,
        next: extracted.gestationMonth,
        text: sourceText,
      });
    }
    next.gestationMonth = extracted.gestationMonth;
  }

  if (
    extracted.systolicBP != null &&
    extracted.diastolicBP != null &&
    (overwrite || next.systolicBP == null || next.diastolicBP == null)
  ) {
    if (
      next.systolicBP != null &&
      next.diastolicBP != null &&
      (next.systolicBP !== extracted.systolicBP ||
        next.diastolicBP !== extracted.diastolicBP)
    ) {
      history.push({
        field: 'bp',
        previous: `${next.systolicBP}/${next.diastolicBP}`,
        next: `${extracted.systolicBP}/${extracted.diastolicBP}`,
        text: sourceText,
      });
    }
    next.systolicBP = extracted.systolicBP;
    next.diastolicBP = extracted.diastolicBP;
  }

  if (extracted.hemoglobin != null && (overwrite || next.hemoglobin == null)) {
    if (next.hemoglobin != null && next.hemoglobin !== extracted.hemoglobin) {
      history.push({
        field: 'hemoglobin',
        previous: next.hemoglobin,
        next: extracted.hemoglobin,
        text: sourceText,
      });
    }
    next.hemoglobin = extracted.hemoglobin;
  }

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

  return { visit: next, history };
}

/**
 * Pairs a single question segment with an optional answer segment (BRIEF §5.1).
 */
export function pairQuestionAnswer(questionText, answerText) {
  const qParsed = parseTranscript(questionText);
  // Both positive and negated mentions in the question indicate what symptom the ASHA asked about
  const askedSymptoms = [...new Set([...qParsed.symptoms, ...qParsed.negated])];

  if (!answerText) {
    return {
      paired: false,
      askedSymptoms,
      unanswered: askedSymptoms,
      extracted: {
        patientName: null,
        gestationMonth: null,
        gestationWeeks: null,
        systolicBP: null,
        diastolicBP: null,
        hemoglobin: null,
        symptoms: [],
        negated: [],
      },
    };
  }

  const polarity = classifyAnswerPolarity(answerText);
  const aParsed = parseTranscript(answerText);
  const combinedSymptoms = new Set(aParsed.symptoms);
  const combinedNegated = new Set(aParsed.negated);

  let paired = false;
  const unanswered = [];

  if (askedSymptoms.length > 0) {
    if (polarity === 'affirmation') {
      paired = true;
      for (const s of askedSymptoms) {
        if (!combinedNegated.has(s)) combinedSymptoms.add(s);
      }
    } else if (polarity === 'denial') {
      paired = true;
      for (const s of askedSymptoms) {
        if (!combinedSymptoms.has(s)) combinedNegated.add(s);
      }
    } else if (
      aParsed.symptoms.length === 0 &&
      aParsed.negated.length === 0
    ) {
      unanswered.push(...askedSymptoms);
    } else {
      paired = true;
    }
  }

  return {
    paired,
    polarity,
    askedSymptoms,
    unanswered,
    extracted: {
      ...aParsed,
      symptoms: [...combinedSymptoms],
      negated: [...combinedNegated],
    },
  };
}

/**
 * Processes an ordered conversation transcript of final ASR segments `{ text, confidence?, t? }`
 * using BRIEF §5.1 rules (no speaker diarization required).
 */
export function processDialogue(segments = []) {
  let visit = {
    patientName: null,
    gestationMonth: null,
    gestationWeeks: null,
    systolicBP: null,
    diastolicBP: null,
    hemoglobin: null,
    symptoms: [],
    negated: [],
  };
  let history = [];
  const unanswered = new Set();
  const pairs = [];

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const text = typeof seg === 'string' ? seg : seg?.text || '';
    if (!text.trim()) continue;

    if (isQuestion(text)) {
      const nextSeg = segments[i + 1];
      const nextText = typeof nextSeg === 'string' ? nextSeg : nextSeg?.text || '';
      const withinWindow =
        nextSeg &&
        (seg.t == null || nextSeg.t == null || nextSeg.t - seg.t <= 10000);

      const nextIsQuestion = nextSeg ? isQuestion(nextText) : false;
      const answerPolarity =
        withinWindow && !nextIsQuestion ? classifyAnswerPolarity(nextText) : null;
      const answerParsed =
        withinWindow && !nextIsQuestion ? parseTranscript(nextText) : null;

      const hasAnswerContent =
        answerPolarity !== null ||
        (answerParsed &&
          (answerParsed.symptoms.length > 0 ||
            answerParsed.negated.length > 0 ||
            answerParsed.systolicBP != null ||
            answerParsed.gestationMonth != null ||
            answerParsed.hemoglobin != null));

      if (withinWindow && !nextIsQuestion && hasAnswerContent) {
        const result = pairQuestionAnswer(text, nextText);
        for (const u of result.unanswered) unanswered.add(u);
        const merged = mergeVisitEntities(visit, result.extracted, {
          history,
          sourceText: nextText,
        });
        visit = merged.visit;
        history = merged.history;
        pairs.push({
          question: text,
          answer: nextText,
          polarity: result.polarity,
          askedSymptoms: result.askedSymptoms,
        });
        i++; // consume paired answer
      } else {
        const result = pairQuestionAnswer(text, null);
        for (const u of result.unanswered) unanswered.add(u);
        pairs.push({
          question: text,
          answer: null,
          polarity: null,
          askedSymptoms: result.askedSymptoms,
        });
      }
    } else {
      const parsed = parseTranscript(text);
      const merged = mergeVisitEntities(visit, parsed, {
        history,
        sourceText: text,
      });
      visit = merged.visit;
      history = merged.history;
    }
  }

  for (const s of visit.symptoms) unanswered.delete(s);
  for (const s of visit.negated) unanswered.delete(s);

  return {
    visit,
    history,
    unanswered: [...unanswered],
    pairs,
  };
}

function buildSummaryText(visit, lang = 'hi') {
  const name = visit.patientName || (lang === 'mr' ? 'रुग्ण' : 'मरीज़');
  const month =
    visit.gestationMonth != null
      ? lang === 'mr'
        ? `${visit.gestationMonth}वा महिना`
        : `${visit.gestationMonth}वां महीना`
      : lang === 'mr'
        ? 'महिना नोंदवलेला नाही'
        : 'महीना दर्ज नहीं';
  const bp =
    visit.systolicBP != null && visit.diastolicBP != null
      ? `${visit.systolicBP}/${visit.diastolicBP}`
      : lang === 'mr'
        ? 'नोंदवलेले नाही'
        : 'दर्ज नहीं';
  const hb =
    visit.hemoglobin != null
      ? `${visit.hemoglobin}`
      : lang === 'mr'
        ? 'नोंदवलेले नाही'
        : 'दर्ज नहीं';
  const syms =
    visit.symptoms.length > 0
      ? visit.symptoms.join(', ')
      : lang === 'mr'
        ? 'कोणतीही लक्षणे नाहीत'
        : 'कोई लक्षण नहीं';

  if (lang === 'mr') {
    return `${name}, ${month}, बीपी ${bp}, हिमोग्लोबिन ${hb}, लक्षणे: ${syms}.`;
  }
  return `${name}, ${month}, बीपी ${bp}, हीमोग्लोबिन ${hb}, लक्षण: ${syms}.`;
}

function extractStepContextualEntity(stepId, spokenText, baseParsed) {
  const norm = normalize(spokenText);
  const patched = { ...baseParsed };

  if (stepId === 'gestationMonth' && patched.gestationMonth == null) {
    const tokens = norm.split(/\s+/);
    for (const tok of tokens) {
      if (ORDINAL_MONTHS[tok]) {
        patched.gestationMonth = ORDINAL_MONTHS[tok];
        break;
      }
      if (/^\d{1,2}$/.test(tok)) {
        patched.gestationMonth = Number(tok);
        break;
      }
    }
  }

  if (stepId === 'bp' && (patched.systolicBP == null || patched.diastolicBP == null)) {
    const nums = [...norm.matchAll(/\b(\d{2,3})\b/g)].map((m) => Number(m[1]));
    if (nums.length >= 2) {
      patched.systolicBP = nums[0];
      patched.diastolicBP = nums[1];
    }
  }

  if (stepId === 'hemoglobin' && patched.hemoglobin == null) {
    const m = norm.match(/\b(\d+(?:\.\d+)?)\b/);
    if (m) {
      patched.hemoglobin = Number(m[1]);
    }
  }

  if (stepId === 'patientName' && !patched.patientName) {
    const polarity = classifyAnswerPolarity(spokenText);
    if (!polarity) {
      const tokens = norm.split(/\s+/).filter(Boolean);
      let start = 0;
      while (start < tokens.length && NON_NAME_WORDS.has(tokens[start])) start++;
      let end = tokens.length - 1;
      while (end >= start && TRAILING_NON_NAME_WORDS.has(tokens[end])) end--;
      const slice = tokens.slice(start, end + 1);
      if (slice.length >= 1 && slice.length <= 3 && slice.every((t) => !/^\d/.test(t))) {
        patched.patientName = slice
          .map((t) => (/^[a-z]/.test(t) ? t[0].toUpperCase() + t.slice(1) : t))
          .join(' ');
      }
    }
  }

  return patched;
}

/**
 * Creates initial state for the guided question-by-question ANC conversation flow.
 */
export function createConversationState(options = {}) {
  const lang = options.lang === 'mr' ? 'mr' : 'hi';
  return {
    lang,
    mode: options.mode === 'quick' ? 'quick' : 'conversation',
    stepIndex: 0,
    status: 'active', // 'active' | 'confirmed'
    visit: {
      patientName: options.initialVisit?.patientName ?? null,
      gestationMonth: options.initialVisit?.gestationMonth ?? null,
      gestationWeeks: options.initialVisit?.gestationWeeks ?? null,
      systolicBP: options.initialVisit?.systolicBP ?? null,
      diastolicBP: options.initialVisit?.diastolicBP ?? null,
      hemoglobin: options.initialVisit?.hemoglobin ?? null,
      symptoms: [...(options.initialVisit?.symptoms || [])],
      negated: [...(options.initialVisit?.negated || [])],
    },
    history: [],
    turns: [],
    skippedSteps: [],
    pendingReask: null,
    retryCount: {},
    lastAction: null,
    summaryText: null,
  };
}

/**
 * Returns the active prompt (or pending re-ask prompt) for the current conversation step.
 */
export function getCurrentPrompt(state) {
  if (state.pendingReask) {
    return state.pendingReask.prompt;
  }
  const step = CONVERSATION_STEPS[state.stepIndex] || CONVERSATION_STEPS[CONVERSATION_STEPS.length - 1];
  return step.prompts[state.lang] || step.prompts.hi;
}

function advanceStepIndex(state, fromIndex) {
  let idx = fromIndex + 1;
  while (idx < CONVERSATION_STEPS.length - 1) {
    const step = CONVERSATION_STEPS[idx];
    // Auto-skip steps already filled earlier in a multi-entity utterance
    if (step.field === 'patientName' && state.visit.patientName) idx++;
    else if (step.field === 'gestationMonth' && state.visit.gestationMonth != null) idx++;
    else if (step.field === 'bp' && state.visit.systolicBP != null && state.visit.diastolicBP != null) idx++;
    else if (step.field === 'hemoglobin' && state.visit.hemoglobin != null) idx++;
    else break;
  }
  return Math.min(idx, CONVERSATION_STEPS.length - 1);
}

/**
 * Processes one spoken user/patient turn in the guided ANC conversation flow.
 * Handles voice commands (next/repeat/skip/back/confirm/reset/read_summary/mode_switch),
 * validates extracted vitals (returning localized re-ask prompts on implausible values),
 * supports corrections, and merges entities into `state.visit`.
 */
export function advanceConversation(state, spokenText, meta = {}) {
  if (!spokenText || typeof spokenText !== 'string' || !spokenText.trim()) {
    return {
      ...state,
      lastAction: 'noop',
    };
  }

  const lang = state.lang;
  const currentStep = CONVERSATION_STEPS[state.stepIndex];
  const intentResult = detectIntent(spokenText);

  // 1. Handle RESET immediately
  if (intentResult.intent === INTENTS.RESET) {
    const fresh = createConversationState({ lang, mode: state.mode });
    return {
      ...fresh,
      lastAction: 'reset',
    };
  }

  // 2. Handle MODE_SWITCH
  if (intentResult.intent === INTENTS.MODE_SWITCH) {
    const targetMode =
      intentResult.meta?.targetMode ||
      (state.mode === 'conversation' ? 'quick' : 'conversation');
    return {
      ...state,
      mode: targetMode,
      lastAction: 'mode_switch',
      turns: [...state.turns, { stepId: currentStep.id, text: spokenText, intent: INTENTS.MODE_SWITCH }],
    };
  }

  // 3. Handle REPEAT
  if (intentResult.intent === INTENTS.REPEAT) {
    return {
      ...state,
      lastAction: 'repeat',
      turns: [...state.turns, { stepId: currentStep.id, text: spokenText, intent: INTENTS.REPEAT }],
    };
  }

  // 4. Handle READ_SUMMARY
  if (intentResult.intent === INTENTS.READ_SUMMARY) {
    return {
      ...state,
      lastAction: 'read_summary',
      summaryText: buildSummaryText(state.visit, lang),
      turns: [...state.turns, { stepId: currentStep.id, text: spokenText, intent: INTENTS.READ_SUMMARY }],
    };
  }

  // 5. Handle BACK
  if (intentResult.intent === INTENTS.BACK) {
    const prevIdx = Math.max(0, state.stepIndex - 1);
    return {
      ...state,
      stepIndex: prevIdx,
      pendingReask: null,
      lastAction: 'back',
      turns: [...state.turns, { stepId: currentStep.id, text: spokenText, intent: INTENTS.BACK }],
    };
  }

  // 6. Handle SKIP
  if (intentResult.intent === INTENTS.SKIP) {
    const nextIdx = Math.min(state.stepIndex + 1, CONVERSATION_STEPS.length - 1);
    return {
      ...state,
      stepIndex: nextIdx,
      pendingReask: null,
      skippedSteps: [...new Set([...state.skippedSteps, currentStep.id])],
      lastAction: 'skip',
      turns: [...state.turns, { stepId: currentStep.id, text: spokenText, intent: INTENTS.SKIP }],
    };
  }

  // 7. Handle NEXT / CONFIRM when no clinical vitals or symptoms are also spoken
  const rawParsed = parseTranscript(spokenText);
  const extracted = extractStepContextualEntity(currentStep.id, spokenText, rawParsed);
  const hasClinicalEntities =
    extracted.gestationMonth != null ||
    extracted.systolicBP != null ||
    extracted.diastolicBP != null ||
    extracted.hemoglobin != null ||
    extracted.symptoms.length > 0 ||
    extracted.negated.length > 0;
  const hasExtractedEntities =
    extracted.patientName != null || hasClinicalEntities;

  if (intentResult.intent === INTENTS.NEXT && !hasClinicalEntities) {
    const nextIdx = Math.min(state.stepIndex + 1, CONVERSATION_STEPS.length - 1);
    return {
      ...state,
      stepIndex: nextIdx,
      pendingReask: null,
      lastAction: 'next',
      turns: [...state.turns, { stepId: currentStep.id, text: spokenText, intent: INTENTS.NEXT }],
    };
  }

  // 8. Handle CONFIRM / SAVE
  if (intentResult.intent === INTENTS.CONFIRM && !hasClinicalEntities) {
    const validation = validateVisit(state.visit, { lang });
    if (
      currentStep.id === 'confirm' ||
      /सेव|सेव्ह|save|confirm|जतन/i.test(spokenText)
    ) {
      if (validation.valid) {
        return {
          ...state,
          status: 'confirmed',
          pendingReask: null,
          lastAction: 'confirm',
          summaryText: buildSummaryText(state.visit, lang),
          turns: [...state.turns, { stepId: currentStep.id, text: spokenText, intent: INTENTS.CONFIRM }],
        };
      }
      return {
        ...state,
        pendingReask: validation.nextReask,
        lastAction: 'reask',
        turns: [...state.turns, { stepId: currentStep.id, text: spokenText, intent: INTENTS.CONFIRM }],
      };
    }

    // Brief "theek hai" at a non-confirm step advances forward
    const nextIdx = Math.min(state.stepIndex + 1, CONVERSATION_STEPS.length - 1);
    return {
      ...state,
      stepIndex: nextIdx,
      pendingReask: null,
      lastAction: 'next',
      turns: [...state.turns, { stepId: currentStep.id, text: spokenText, intent: INTENTS.CONFIRM }],
    };
  }

  // 8b. Handle plain affirmation/denial when waiting on a low-confidence number confirmation
  const polarityPre = classifyAnswerPolarity(spokenText);
  if (
    state.pendingReask?.kind === 'low_confidence' &&
    !hasExtractedEntities &&
    polarityPre
  ) {
    if (polarityPre === 'affirmation') {
      const nextIdx = advanceStepIndex(state, state.stepIndex);
      return {
        ...state,
        stepIndex: nextIdx,
        pendingReask: null,
        lastAction: 'answered',
        summaryText: buildSummaryText(state.visit, lang),
        turns: [...state.turns, { stepId: currentStep.id, text: spokenText }],
      };
    }
    if (polarityPre === 'denial') {
      const field = state.pendingReask.field;
      const clearedVisit = { ...state.visit };
      if (field === 'bp') {
        clearedVisit.systolicBP = null;
        clearedVisit.diastolicBP = null;
      } else if (field === 'gestationMonth') {
        clearedVisit.gestationMonth = null;
      } else if (field === 'hemoglobin') {
        clearedVisit.hemoglobin = null;
      }
      const reaskCheck = validateVisit(clearedVisit, { lang });
      return {
        ...state,
        visit: clearedVisit,
        pendingReask: reaskCheck.nextReask,
        lastAction: 'reask',
        turns: [...state.turns, { stepId: currentStep.id, text: spokenText }],
      };
    }
  }

  // 9. Validate any newly extracted vitals before committing them to state.visit
  const retryCount = { ...state.retryCount };
  if (extracted.systolicBP != null || extracted.diastolicBP != null) {
    const bpCheck = validateBP(extracted.systolicBP, extracted.diastolicBP, lang);
    if (!bpCheck.valid) {
      retryCount.bp = (retryCount.bp || 0) + 1;
      return {
        ...state,
        retryCount,
        pendingReask: {
          field: 'bp',
          kind: 'invalid',
          reason: bpCheck.reason,
          prompt: bpCheck.reaskPrompt,
          prompts: bpCheck.prompts,
        },
        lastAction: 'reask',
        turns: [...state.turns, { stepId: currentStep.id, text: spokenText, reask: bpCheck.reason }],
      };
    }
  }

  if (extracted.gestationMonth != null) {
    const monthCheck = validateMonth(extracted.gestationMonth, lang);
    if (!monthCheck.valid) {
      retryCount.gestationMonth = (retryCount.gestationMonth || 0) + 1;
      return {
        ...state,
        retryCount,
        pendingReask: {
          field: 'gestationMonth',
          kind: 'invalid',
          reason: monthCheck.reason,
          prompt: monthCheck.reaskPrompt,
          prompts: monthCheck.prompts,
        },
        lastAction: 'reask',
        turns: [...state.turns, { stepId: currentStep.id, text: spokenText, reask: monthCheck.reason }],
      };
    }
  }

  if (extracted.hemoglobin != null) {
    const hbCheck = validateHemoglobin(extracted.hemoglobin, lang);
    if (!hbCheck.valid) {
      retryCount.hemoglobin = (retryCount.hemoglobin || 0) + 1;
      return {
        ...state,
        retryCount,
        pendingReask: {
          field: 'hemoglobin',
          kind: 'invalid',
          reason: hbCheck.reason,
          prompt: hbCheck.reaskPrompt,
          prompts: hbCheck.prompts,
        },
        lastAction: 'reask',
        turns: [...state.turns, { stepId: currentStep.id, text: spokenText, reask: hbCheck.reason }],
      };
    }
  }

  // Low-confidence check if caller passed STT confidence < 0.75
  if (
    typeof meta.confidence === 'number' &&
    meta.confidence > 0 &&
    meta.confidence < 0.75 &&
    extracted.systolicBP != null &&
    extracted.diastolicBP != null
  ) {
    const mergedLow = mergeVisitEntities(state.visit, extracted, {
      history: state.history,
      sourceText: spokenText,
    });
    const validation = validateVisit(mergedLow.visit, {
      lang,
      sttConfidence: { bp: meta.confidence },
    });
    if (validation.lowConfidenceFields.length > 0) {
      return {
        ...state,
        visit: mergedLow.visit,
        history: mergedLow.history,
        pendingReask: validation.nextReask,
        lastAction: 'confirm_number',
        turns: [...state.turns, { stepId: currentStep.id, text: spokenText }],
      };
    }
  }

  // 10. Merge valid extracted entities into visit
  const merged = mergeVisitEntities(state.visit, extracted, {
    history: state.history,
    sourceText: spokenText,
  });

  // If answering symptoms step with a plain denial ("नहीं" / "नाही"), advance cleanly
  const polarity = classifyAnswerPolarity(spokenText);
  const answeredCurrentStep =
    hasExtractedEntities ||
    (currentStep.id === 'symptoms' && polarity !== null);

  // If currently correcting on confirm step, stay on confirm step with refreshed summary
  const nextIndex =
    currentStep.id === 'confirm'
      ? state.stepIndex
      : answeredCurrentStep
        ? advanceStepIndex({ ...state, visit: merged.visit }, state.stepIndex)
        : state.stepIndex;

  const nextState = {
    ...state,
    visit: merged.visit,
    history: merged.history,
    stepIndex: nextIndex,
    pendingReask: null,
    lastAction: answeredCurrentStep ? 'answered' : 'unrecognized',
    summaryText: buildSummaryText(merged.visit, lang),
    turns: [...state.turns, { stepId: currentStep.id, text: spokenText }],
  };

  return nextState;
}

export default {
  CONVERSATION_STEPS,
  isQuestion,
  classifyAnswerPolarity,
  mergeVisitEntities,
  pairQuestionAnswer,
  processDialogue,
  createConversationState,
  getCurrentPrompt,
  advanceConversation,
};
