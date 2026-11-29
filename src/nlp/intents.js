import { normalize } from './normalize.js';

export const INTENTS = {
  NEXT: 'NEXT',
  REPEAT: 'REPEAT',
  SKIP: 'SKIP',
  BACK: 'BACK',
  CONFIRM: 'CONFIRM',
  RESET: 'RESET',
  READ_SUMMARY: 'READ_SUMMARY',
  MODE_SWITCH: 'MODE_SWITCH',
  END_VISIT: 'END_VISIT',
  NEXT_VISIT: 'NEXT_VISIT',
};

const B_START = '(?<=^|\\s)';
const B_END = '(?=$|\\s)';

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildPhraseRegex(phrases) {
  const sorted = [...phrases].sort((a, b) => b.length - a.length);
  return new RegExp(
    `${B_START}(${sorted.map(escapeRegex).join('|')})${B_END}`,
    'i'
  );
}

/**
 * Multi-word / unambiguous phrases safe to match in longer utterances.
 */
const EXPLICIT_INTENT_RULES = [
  {
    intent: INTENTS.MODE_SWITCH,
    phrases: [
      'switch to quick mode',
      'switch to conversation mode',
      'quick mode',
      'conversation mode',
      'क्विक मोड',
      'कन्वर्सेशन मोड',
      'बातचीत मोड',
      'संवाद मोड',
      'फटाफट मोड',
      'मोड बदलो',
      'मोड बदला',
      'mode badlo',
      'mode badla',
      'change mode',
    ],
  },
  {
    intent: INTENTS.RESET,
    phrases: [
      'naya patient',
      'naya mareez',
      'naya mariz',
      'naya visit',
      'new patient',
      'नया मरीज़',
      'नया मरीज',
      'नया पेशेंट',
      'नवीन पेशंट',
      'नवा पेशंट',
      'नवीन रुग्ण',
      'फिर से शुरू',
      'शुरू से',
      'shuru se',
      'पुन्हा सुरू करा',
    ],
  },
  {
    intent: INTENTS.READ_SUMMARY,
    phrases: [
      'padh ke sunao',
      'padh kar sunao',
      'padhkar sunao',
      'read summary',
      'पढ़ के सुनाओ',
      'पढ़कर सुनाओ',
      'पढ के सुनाओ',
      'सारांश बताओ',
      'सारांश सुनाओ',
      'वाचून दाखवा',
      'वाचून सांगा',
      'सारांश सांगा',
      'bol ke batao',
      'बोल के बताओ',
    ],
  },
  {
    intent: INTENTS.END_VISIT,
    phrases: [
      'visit khatam',
      'विजिट खत्म',
      'विझिट संपली',
      'भेट संपली',
      'end visit',
    ],
  },
  {
    intent: INTENTS.NEXT_VISIT,
    phrases: [
      'aaj kiske ghar pehle jaana hai',
      'kiske ghar pehle jaana hai',
      'kiske ghar jaana hai',
      'आज पहिले कोणाकडे जायचं',
      'कोणाकडे जायचं',
      'आज किसके घर पहले जाना है',
      'किसके घर जाना है',
      'who is next',
    ],
  },
  {
    intent: INTENTS.CONFIRM,
    phrases: [
      'theek hai',
      'thik hai',
      'sahi hai',
      'save karo',
      'save kara',
      'confirm karo',
      'ठीक है',
      'सही है',
      'सेव करो',
      'सेव करा',
      'सेव्ह करा',
      'जतन करा',
      'बरोबर आहे',
      'हो बरोबर आहे',
      'हाँ ठीक है',
      'हां ठीक है',
    ],
  },
  {
    intent: INTENTS.REPEAT,
    phrases: [
      'dobara bolo',
      'dobara pucho',
      'phir se bolo',
      'fir se bolo',
      'ek baar aur',
      'दोबारा बोलो',
      'दोबारा पूछो',
      'फिर से बोलो',
      'एक बार और',
      'पुन्हा सांगा',
      'पुन्हा बोला',
      'परत सांगा',
    ],
  },
  {
    intent: INTENTS.SKIP,
    phrases: [
      'chhodo',
      'chodo',
      'rehne do',
      'jane do',
      'छोड़ो',
      'छोडो',
      'रहने दो',
      'जाने दो',
      'सोडून द्या',
      'सोडा',
    ],
  },
  {
    intent: INTENTS.NEXT,
    phrases: [
      'aage badho',
      'aage chalo',
      'agla sawal',
      'next question',
      'आगे बढ़ो',
      'आगे चलो',
      'अगला सवाल',
      'पुढे जा',
      'पुढे चला',
      'पुढचा प्रश्न',
    ],
  },
  {
    intent: INTENTS.BACK,
    phrases: [
      'peeche jao',
      'piche jao',
      'wapas jao',
      'pichla sawal',
      'पीछे जाओ',
      'वापस जाओ',
      'पिछला सवाल',
      'मागे जा',
      'मागे घ्या',
      'मागचा प्रश्न',
    ],
  },
];

/**
 * Single-word short commands (matched only when the utterance is brief
 * so clinical phrases like "आंखों के आगे अंधेरा" are never misclassified).
 */
const SHORT_INTENT_RULES = [
  { intent: INTENTS.RESET, phrases: ['reset'] },
  { intent: INTENTS.READ_SUMMARY, phrases: ['summary', 'सारांश'] },
  { intent: INTENTS.CONFIRM, phrases: ['confirm', 'save', 'सेव', 'सेव्ह', 'बरोबर'] },
  { intent: INTENTS.REPEAT, phrases: ['dobara', 'repeat', 'दोबारा', 'दुबारा', 'पुन्हा'] },
  { intent: INTENTS.SKIP, phrases: ['skip', 'छोड़ो', 'छोडो', 'सोडा'] },
  { intent: INTENTS.NEXT, phrases: ['aage', 'next', 'आगे', 'पुढे'] },
  { intent: INTENTS.BACK, phrases: ['peeche', 'piche', 'back', 'पीछे', 'मागे'] },
];

const COMPILED_EXPLICIT = EXPLICIT_INTENT_RULES.map((r) => ({
  intent: r.intent,
  regex: buildPhraseRegex(r.phrases),
}));

const COMPILED_SHORT = SHORT_INTENT_RULES.map((r) => ({
  intent: r.intent,
  regex: buildPhraseRegex(r.phrases),
}));

function inferTargetMode(text) {
  if (/(?:quick|क्विक|फटाफट|तेज)/i.test(text)) return 'quick';
  if (/(?:conversation|कन्वर्सेशन|बातचीत|संवाद)/i.test(text)) {
    return 'conversation';
  }
  return null;
}

/**
 * Detects a guided-flow or queue voice command in Devanagari Hindi, Marathi, or Hinglish.
 * @param {string} rawText
 * @returns {{
 *   intent: string | null,
 *   confidence: 'high' | 'medium' | null,
 *   matchedPhrase: string | null,
 *   meta: { targetMode?: 'quick' | 'conversation' | null }
 * }}
 */
export function detectIntent(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    return { intent: null, confidence: null, matchedPhrase: null, meta: {} };
  }

  const norm = normalize(rawText);
  if (!norm) {
    return { intent: null, confidence: null, matchedPhrase: null, meta: {} };
  }

  for (const rule of COMPILED_EXPLICIT) {
    const m = rule.regex.exec(norm);
    if (m) {
      const meta =
        rule.intent === INTENTS.MODE_SWITCH
          ? { targetMode: inferTargetMode(norm) }
          : {};
      return {
        intent: rule.intent,
        confidence: 'high',
        matchedPhrase: m[1],
        meta,
      };
    }
  }

  const words = norm.split(/\s+/);
  // Guard: short-word commands only fire in brief utterances (<= 3 words)
  // and never when preceded by postpositions like "के आगे" ("आंखों के आगे अंधेरा").
  if (words.length <= 3 && !/(?:के|की|का|ke|ki|ka)\s+(?:आगे|पीछे|aage|peeche)/i.test(norm)) {
    for (const rule of COMPILED_SHORT) {
      const m = rule.regex.exec(norm);
      if (m) {
        return {
          intent: rule.intent,
          confidence: words.length === 1 ? 'high' : 'medium',
          matchedPhrase: m[1],
          meta: {},
        };
      }
    }
  }

  return { intent: null, confidence: null, matchedPhrase: null, meta: {} };
}

export default detectIntent;
