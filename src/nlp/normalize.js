import {
  CANONICAL_TOKENS,
  DECIMAL_SEPARATORS,
  DEVANAGARI_DIGITS,
  FIXED_HUNDRED_PHRASES,
  HALF_MODIFIERS,
  HUNDRED_COMPOUNDS,
  NUMBER_WORDS,
  QUARTER_MINUS_MODIFIERS,
  QUARTER_PLUS_MODIFIERS,
  STANDALONE_FRACTIONS,
} from './lexicon.js';

const B_START = '(?<=^|\\s)';
const B_END = '(?=$|\\s)';

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Applies a global regex replacement while preserving character start/end
 * offsets back to the original input string.
 */
function replaceWithOffsets(state, regex, replacer) {
  const { text, srcStart, srcEnd } = state;
  const globalRegex = new RegExp(
    regex.source,
    regex.flags.includes('g') ? regex.flags : `${regex.flags}g`
  );

  let outText = '';
  const outStart = [];
  const outEnd = [];
  let lastIdx = 0;

  for (const match of text.matchAll(globalRegex)) {
    const mStart = match.index;
    const mStr = match[0];
    if (mStr.length === 0) continue;
    const mEnd = mStart + mStr.length;

    for (let i = lastIdx; i < mStart; i++) {
      outText += text[i];
      outStart.push(srcStart[i]);
      outEnd.push(srcEnd[i]);
    }

    const replacement =
      typeof replacer === 'function'
        ? replacer(...match, match.index, text)
        : replacer;
    const origStart = srcStart[mStart];
    const origEnd = srcEnd[mEnd - 1];
    for (let j = 0; j < replacement.length; j++) {
      outText += replacement[j];
      outStart.push(origStart);
      outEnd.push(origEnd);
    }

    lastIdx = mEnd;
  }

  for (let i = lastIdx; i < text.length; i++) {
    outText += text[i];
    outStart.push(srcStart[i]);
    outEnd.push(srcEnd[i]);
  }

  return { text: outText, srcStart: outStart, srcEnd: outEnd };
}

/**
 * Collapses consecutive whitespace and trims leading/trailing whitespace
 * while maintaining source character offsets.
 */
function collapseSpacesWithOffsets(state) {
  let trimmed = replaceWithOffsets(state, /^\s+|\s+$/g, '');
  trimmed = replaceWithOffsets(trimmed, /\s{2,}/g, ' ');
  return trimmed;
}

// Prebuild sorted phrase patterns once at module load
const UNIT_WORDS_1_TO_99 = Object.entries(NUMBER_WORDS)
  .filter(([, val]) => val >= 1 && val <= 99)
  .sort((a, b) => b[0].length - a[0].length);

const UNIT_PATTERN = UNIT_WORDS_1_TO_99.map(([w]) => escapeRegex(w)).join('|');

const ALL_NUMBER_WORDS_SORTED = Object.keys(NUMBER_WORDS).sort(
  (a, b) => b.length - a.length
);
const ALL_NUMBER_REGEX = new RegExp(
  `${B_START}(${ALL_NUMBER_WORDS_SORTED.map(escapeRegex).join('|')})${B_END}`,
  'g'
);

const STANDALONE_FRAC_REGEX = new RegExp(
  `${B_START}(${Object.keys(STANDALONE_FRACTIONS)
    .sort((a, b) => b.length - a.length)
    .map(escapeRegex)
    .join('|')})${B_END}`,
  'g'
);

const HALF_MOD_REGEX = new RegExp(
  `${B_START}(?:${HALF_MODIFIERS.map(escapeRegex).join('|')})\\s+(\\d+)${B_END}`,
  'g'
);
const QUARTER_PLUS_REGEX = new RegExp(
  `${B_START}(?:${QUARTER_PLUS_MODIFIERS.map(escapeRegex).join('|')})\\s+(\\d+)${B_END}`,
  'g'
);
const QUARTER_MINUS_REGEX = new RegExp(
  `${B_START}(?:${QUARTER_MINUS_MODIFIERS.map(escapeRegex).join('|')})\\s+(\\d+)${B_END}`,
  'g'
);

const DECIMAL_SEP_REGEX = new RegExp(
  `(\\d+)\\s+(?:${DECIMAL_SEPARATORS.map(escapeRegex).join('|')})\\s+(\\d+)`,
  'g'
);

function buildTokenRegex(phrases) {
  const sorted = [...phrases].sort((a, b) => b.length - a.length);
  return new RegExp(
    `${B_START}(?:${sorted.map(escapeRegex).join('|')})${B_END}`,
    'g'
  );
}

const BP_REGEX = buildTokenRegex(CANONICAL_TOKENS.BP);
const BY_WORD_REGEX = buildTokenRegex(CANONICAL_TOKENS.BY);
const HB_REGEX = buildTokenRegex(CANONICAL_TOKENS.HB);
const MONTH_REGEX = buildTokenRegex(CANONICAL_TOKENS.MONTH);
const WEEKS_REGEX = buildTokenRegex(CANONICAL_TOKENS.WEEKS);

const BLEEDING_FOLLOW_WORDS =
  '(?:तो\\s+|तोह\\s+|toh\\s+|to\\s+)?(?:नहीं\\s+|नही\\s+|नाही\\s+|nahi\\s+|nahin\\s+|naahi\\s+)?(?:आ\\s*रहा|आ\\s*रही|आना|आता|आती|जा\\s*रहा|जाणे|जाते|जात|बह\\s*रहा|बहना|गिर\\s*रहा|गिरना|निकल\\s*रहा|aa\\s*raha|aa\\s*rahi|aana|aata|ja\\s*raha|jane|jate|beh\\s*raha|behna|gir\\s*raha|girna|nikal)';

const HB_CONTEXT_LOOKAHEAD = new RegExp(
  `^(?:(?:की|का|के|में|है|आहे|is|was|level|test|जांच|तपासणी)\\s+){0,2}(?:\\d+(?:\\.\\d+)?|ग्राम|ग्रॅम|gram|grams|gm|g/dl|कम|कितना|किती)(?:$|\\s)`,
  ''
);

const HB_CONTEXT_LOOKBEHIND = new RegExp(
  `(?:^|\\s)(?:\\d+(?:\\.\\d+)?(?:\\s+(?:ग्राम|ग्रॅम|gram|grams|gm|g/dl))?)$`
);

const BLEEDING_FOLLOW_REGEX = new RegExp(`^${BLEEDING_FOLLOW_WORDS}(?:$|\\s)`);
const HB_CONTEXT_WORD_REGEX = buildTokenRegex(CANONICAL_TOKENS.HB_CONTEXTUAL);

/**
 * Normalizes mixed-script Hindi/Marathi/Hinglish speech text into canonical form
 * and returns `{ text, srcStart, srcEnd }` so extracted spans map back to `rawText`.
 */
export function normalizeWithOffsets(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    return { text: '', srcStart: [], srcEnd: [] };
  }

  let state = {
    text: rawText,
    srcStart: Array.from({ length: rawText.length }, (_, i) => i),
    srcEnd: Array.from({ length: rawText.length }, (_, i) => i + 1),
  };

  // 1. Devanagari digits -> ASCII digits
  state = replaceWithOffsets(state, /[०-९]/g, (d) => DEVANAGARI_DIGITS[d] ?? d);

  // 2. Lowercase ASCII letters
  state = replaceWithOffsets(state, /[A-Z]+/g, (s) => s.toLowerCase());

  // 3. Normalize dotted abbreviations (b.p., h.b., बी.पी.) & unit g/dl before punctuation stripping
  state = replaceWithOffsets(state, /b\.p\.?/g, 'bp');
  state = replaceWithOffsets(state, /h\.b\.?/g, 'hb');
  state = replaceWithOffsets(state, /बी\.पी\.?/g, 'बीपी');
  state = replaceWithOffsets(state, /\bg\s*\/\s*dl\b/g, 'gram');

  // Strip punctuation except '/' (for BP) and decimal '.' between digits
  state = replaceWithOffsets(state, /(?<!\d)\.(?!\d)/g, ' ');
  state = replaceWithOffsets(state, /[,;:!?()[\]"'।॥—–-]+/g, ' ');
  // Pad '/' so token boundaries around BP slashes are clean
  state = replaceWithOffsets(state, /\s*\/\s*/g, ' / ');
  state = collapseSpacesWithOffsets(state);

  // 4. Compound hundreds (100-200) -> ASCII digits
  for (const { pattern, base, optionalSpace } of HUNDRED_COMPOUNDS.map((c) => ({
    ...c,
    optionalSpace: c.pattern.includes('शे') || c.pattern.includes('ekshe'),
  }))) {
    const gap = optionalSpace ? '\\s*' : '\\s+';
    const compoundRegex = new RegExp(
      `${B_START}(?:${pattern})${gap}(${UNIT_PATTERN}|\\d{1,2})${B_END}`,
      'g'
    );
    state = replaceWithOffsets(state, compoundRegex, (_, unit) => {
      const n = NUMBER_WORDS[unit] ?? Number(unit);
      if (!Number.isFinite(n) || n < 1 || n > 99) return `${base} ${unit}`;
      return String(base + n);
    });
  }

  for (const { pattern, value } of FIXED_HUNDRED_PHRASES) {
    const fixedRegex = new RegExp(`${B_START}(?:${pattern})${B_END}`, 'g');
    state = replaceWithOffsets(state, fixedRegex, String(value));
  }

  // 5. Base number words (0-100, 150, 200) -> ASCII digits
  state = replaceWithOffsets(state, ALL_NUMBER_REGEX, (word) =>
    String(NUMBER_WORDS[word] ?? word)
  );

  // 6. Fractions & decimals -> ASCII decimals
  state = replaceWithOffsets(state, STANDALONE_FRAC_REGEX, (word) =>
    String(STANDALONE_FRACTIONS[word] ?? word)
  );
  state = replaceWithOffsets(state, HALF_MOD_REGEX, (_, n) =>
    String(Number(n) + 0.5)
  );
  state = replaceWithOffsets(state, QUARTER_PLUS_REGEX, (_, n) =>
    String(Number(n) + 0.25)
  );
  state = replaceWithOffsets(state, QUARTER_MINUS_REGEX, (_, n) =>
    String(Number(n) - 0.25)
  );
  state = replaceWithOffsets(
    state,
    DECIMAL_SEP_REGEX,
    (_, whole, frac) => `${whole}.${frac}`
  );

  // 7. Canonical lexicon tokens
  state = replaceWithOffsets(state, BP_REGEX, 'BP');
  state = replaceWithOffsets(state, BY_WORD_REGEX, 'BY');
  state = replaceWithOffsets(state, /(?<=^|\s)\/(?=$|\s)/g, 'BY');
  state = replaceWithOffsets(state, HB_REGEX, 'HB');
  state = replaceWithOffsets(state, MONTH_REGEX, 'MONTH');
  state = replaceWithOffsets(state, WEEKS_REGEX, 'WEEKS');

  // Contextual HB words (खून/रक्त/khoon): map to HB only when not part of bleeding phrase
  // and when near a numeric/Hb measurement context.
  state = replaceWithOffsets(state, HB_CONTEXT_WORD_REGEX, (...args) => {
    const match = args[0];
    const offset = args[args.length - 2];
    const fullStr = args[args.length - 1];
    const after = fullStr.slice(offset + match.length).trimStart();
    const before = fullStr.slice(0, offset).trimEnd();

    if (BLEEDING_FOLLOW_REGEX.test(after)) {
      return match;
    }
    if (HB_CONTEXT_LOOKAHEAD.test(after) || HB_CONTEXT_LOOKBEHIND.test(before)) {
      return 'HB';
    }
    return match;
  });

  state = collapseSpacesWithOffsets(state);
  return state;
}

/**
 * Normalizes mixed-script Hindi/Marathi/Hinglish speech text into canonical form.
 * @param {string} text
 * @returns {string}
 */
export function normalize(text) {
  return normalizeWithOffsets(text).text;
}

export default normalize;
