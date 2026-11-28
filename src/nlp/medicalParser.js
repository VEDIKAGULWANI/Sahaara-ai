import {
  CLAUSE_BREAK_WORDS,
  NEGATION_WORDS,
  NON_NAME_WORDS,
  ORDINAL_MONTHS,
  PRE_NEGATION_WORDS,
  SYMPTOM_LEXICON,
  TRAILING_NON_NAME_WORDS,
} from './lexicon.js';
import { normalizeWithOffsets } from './normalize.js';

const B_START = '(?<=^|\\s)';
const B_END = '(?=$|\\s)';

const CONJUNCTION_WORDS = new Set(['और', 'आणि', 'aur', 'ani', 'and']);

const AFFIRMATIVE_COPULA = new Set([
  'है', 'हैं', 'था', 'थी', 'थे', 'आहे', 'आहेत', 'होता', 'होती', 'होते',
  'hai', 'hain', 'tha', 'thi', 'aahe', 'aahet', 'is', 'are', 'was',
]);

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function tokenizeWithSpans(text) {
  const tokens = [];
  for (const m of text.matchAll(/\S+/g)) {
    tokens.push({
      text: m[0],
      start: m.index,
      end: m.index + m[0].length,
    });
  }
  return tokens;
}

function toOriginalSpan(normStart, normEnd, mapState) {
  if (
    normStart == null ||
    normEnd == null ||
    normEnd <= normStart ||
    mapState.srcStart.length === 0
  ) {
    return null;
  }
  const safeStart = Math.max(0, Math.min(normStart, mapState.srcStart.length - 1));
  const safeEnd = Math.max(safeStart, Math.min(normEnd - 1, mapState.srcEnd.length - 1));
  return [mapState.srcStart[safeStart], mapState.srcEnd[safeEnd]];
}

function formatName(rawTokens) {
  return rawTokens
    .map((tok) => {
      if (/^[a-z]/.test(tok)) {
        return tok.charAt(0).toUpperCase() + tok.slice(1);
      }
      return tok;
    })
    .join(' ');
}

function extractBP(normText, mapState) {
  const matches = [];

  // 1. Explicit "N BY N" (covers N/N, N by N, N बटा N, N ओवर N)
  const byRegex = new RegExp(
    `(?:BP\\s+)?(\\d{2,3})\\s+BY\\s+(\\d{2,3})(?=$|\\s)`,
    'g'
  );
  for (const m of normText.matchAll(byRegex)) {
    matches.push({
      systolic: Number(m[1]),
      diastolic: Number(m[2]),
      start: m.index,
      end: m.index + m[0].length,
      confidence: 'high',
    });
  }

  // 2. Hindi / Marathi positional: "upar ka N niche ka N" / "वरचा N खालचा N"
  const posRegex = new RegExp(
    `${B_START}(?:ऊपर\\s+का|ऊपरी|वरचा|वरचं|upar\\s+ka|upri|varcha|varch)\\s+(?:BP\\s+)?(\\d{2,3})\\s+(?:(?:है|आहे|और|आणि|aur|ani)\\s+){0,3}(?:नीचे\\s+का|निचला|खालचा|खालचं|niche\\s+ka|neeche\\s+ka|nichla|khalcha|khalch)\\s+(?:BP\\s+)?(\\d{2,3})${B_END}`,
    'g'
  );
  for (const m of normText.matchAll(posRegex)) {
    matches.push({
      systolic: Number(m[1]),
      diastolic: Number(m[2]),
      start: m.index,
      end: m.index + m[0].length,
      confidence: 'high',
    });
  }

  // 3. Bare pair after BP: "BP 140 90"
  if (matches.length === 0) {
    const bareRegex = new RegExp(
      `${B_START}BP\\s+(?:है\\s+|आहे\\s+|is\\s+)?(\\d{2,3})\\s+(\\d{2,3})${B_END}`,
      'g'
    );
    for (const m of normText.matchAll(bareRegex)) {
      matches.push({
        systolic: Number(m[1]),
        diastolic: Number(m[2]),
        start: m.index,
        end: m.index + m[0].length,
        confidence: 'medium',
      });
    }
  }

  if (matches.length === 0) return null;

  // Latest BP match wins (supports inline self-corrections)
  matches.sort((a, b) => a.start - b.start);
  const chosen = matches[matches.length - 1];
  return {
    systolicBP: chosen.systolic,
    diastolicBP: chosen.diastolic,
    confidence: chosen.confidence,
    span: toOriginalSpan(chosen.start, chosen.end, mapState),
    normStart: chosen.start,
  };
}

function extractGestation(normText, mapState) {
  let gestationMonth = null;
  let gestationWeeks = null;
  let span = null;
  let normStart = null;
  let confidence = null;

  const ordinalPattern = Object.keys(ORDINAL_MONTHS)
    .sort((a, b) => b.length - a.length)
    .map(escapeRegex)
    .join('|');

  // 1. Ordinal + MONTH: "आठवां MONTH", "satva MONTH", "7th MONTH"
  const ordMonthRegex = new RegExp(
    `${B_START}(${ordinalPattern})\\s+MONTH${B_END}`,
    'g'
  );
  for (const m of normText.matchAll(ordMonthRegex)) {
    const val = ORDINAL_MONTHS[m[1]];
    if (val) {
      gestationMonth = val;
      span = toOriginalSpan(m.index, m.index + m[0].length, mapState);
      normStart = m.index;
      confidence = 'high';
    }
  }

  // 2. Digit + optional suffix + MONTH or MONTH + digit
  if (gestationMonth === null) {
    const numMonthRegex = new RegExp(
      `${B_START}(\\d{1,2})(?:वा|वां|वे|व्या|व|th|st|nd|rd)?\\s+MONTH${B_END}`,
      'g'
    );
    for (const m of normText.matchAll(numMonthRegex)) {
      gestationMonth = Number(m[1]);
      span = toOriginalSpan(m.index, m.index + m[0].length, mapState);
      normStart = m.index;
      confidence = 'high';
    }
  }

  if (gestationMonth === null) {
    const monthNumRegex = new RegExp(
      `${B_START}MONTH\\s+(?:है\\s+|आहे\\s+|चल\\s+रहा\\s+|सुरू\\s+|is\\s+)?(\\d{1,2})${B_END}`,
      'g'
    );
    for (const m of normText.matchAll(monthNumRegex)) {
      gestationMonth = Number(m[1]);
      span = toOriginalSpan(m.index, m.index + m[0].length, mapState);
      normStart = m.index;
      confidence = 'high';
    }
  }

  // 3. Standalone ordinal in clear pregnancy context without MONTH word (e.g. "आठवां चल रहा")
  if (gestationMonth === null) {
    const ordStandaloneRegex = new RegExp(
      `${B_START}(${ordinalPattern})(?=\\s+(?:चल\\s+रहा|सुरू|लग\\s+रहा|chal\\s+raha|shuru|BP|HB))`,
      'g'
    );
    for (const m of normText.matchAll(ordStandaloneRegex)) {
      const val = ORDINAL_MONTHS[m[1]];
      if (val) {
        gestationMonth = val;
        span = toOriginalSpan(m.index, m.index + m[0].length, mapState);
        normStart = m.index;
        confidence = 'medium';
      }
    }
  }

  // 4. Weeks -> gestationWeeks (and derive month if missing)
  const weeksRegex = new RegExp(
    `${B_START}(\\d{1,2})\\s+WEEKS${B_END}`,
    'g'
  );
  for (const m of normText.matchAll(weeksRegex)) {
    const weeks = Number(m[1]);
    gestationWeeks = weeks;
    if (gestationMonth === null) {
      gestationMonth = Math.min(9, Math.max(1, Math.round(weeks / 4)));
      span = toOriginalSpan(m.index, m.index + m[0].length, mapState);
      normStart = m.index;
      confidence = 'high';
    }
  }

  return { gestationMonth, gestationWeeks, span, normStart, confidence };
}

function extractHemoglobin(normText, mapState) {
  const unitOpt = '(?:\\s+(?:ग्राम|ग्रॅम|gram|grams|gm))?';
  const hbFollowRegex = new RegExp(
    `${B_START}HB\\s+(?:(?:है|आहे|is|was|level|का|की|चे|आया|आला)\\s+){0,2}(\\d+(?:\\.\\d+)?)${unitOpt}(?=$|\\s)`,
    'g'
  );
  const hbPrecedeRegex = new RegExp(
    `${B_START}(\\d+(?:\\.\\d+)?)${unitOpt}\\s+HB${B_END}`,
    'g'
  );

  const matches = [];
  for (const m of normText.matchAll(hbFollowRegex)) {
    matches.push({
      val: Number(m[1]),
      start: m.index,
      end: m.index + m[0].length,
    });
  }
  for (const m of normText.matchAll(hbPrecedeRegex)) {
    matches.push({
      val: Number(m[1]),
      start: m.index,
      end: m.index + m[0].length,
    });
  }

  if (matches.length === 0) return null;
  matches.sort((a, b) => a.start - b.start);
  const chosen = matches[matches.length - 1];
  return {
    hemoglobin: chosen.val,
    confidence: 'high',
    span: toOriginalSpan(chosen.start, chosen.end, mapState),
    normStart: chosen.start,
  };
}

// Discontinuous verb-object symptom regexes (e.g. "khoon toh nahi aa raha")
const DISCONTINUOUS_SYMPTOMS = [
  {
    tag: 'bleeding',
    regex: new RegExp(
      `${B_START}(?:खून|khoon|रक्त|rakta)\\s+(?:\\S+\\s+){0,3}(?:आ\\s+रहा|आ\\s+रही|आना|जा\\s+रहा|बह\\s+रहा|गिर\\s+रहा|aa\\s+raha|aa\\s+rahi|aana|ja\\s+raha|beh\\s+raha|gir\\s+raha|jane|jate)${B_END}`,
      'g'
    ),
    allowInternalNegation: true,
  },
  {
    tag: 'leakingFluid',
    regex: new RegExp(
      `${B_START}(?:पानी|पाणी|paani|pani)\\s+(?:\\S+\\s+){0,3}(?:गिर\\s+रहा|गिर\\s+रही|गिरना|बह\\s+रहा|आ\\s+रहा|जा\\s+रहा|जाते|जाणे|गळतं|गळते|गळणे|gir\\s+raha|girna|beh\\s*raha|aa\\s*raha|ja\\s*raha|jane|jate|galte)${B_END}`,
      'g'
    ),
    allowInternalNegation: true,
  },
  {
    tag: 'breathlessness',
    regex: new RegExp(
      `${B_START}(?:सांस|साँस|saans|sans|दम|dam|धाप|dhap)\\s+(?:\\S+\\s+){0,3}(?:फूल\\s+रही|फूल\\s+रहा|फूलना|फूलती|लागते|लागतो|लागणे|घुट|phool\\s+rahi|phoolna|phoolti|fulna|lagne|lagto|lagte|ghut)${B_END}`,
      'g'
    ),
    allowInternalNegation: true,
  },
  {
    tag: 'reducedFetalMovement',
    regex: new RegExp(
      `${B_START}(?:बच्चा|बच्चे|बाळ|बाळाची|bachcha|bacha|bachche|bal|balachi)\\s+(?:\\S+\\s+){0,3}(?:कम\\s+हिल|कम\\s+खेल|हिल\\s+नहीं|नहीं\\s+हिल|हलचल\\s+कम|हलचल\\s+नाही|कमी\\s+हल|हलत\\s+नाही|kam\\s+hil|hil\\s+nahi|nahi\\s+hil|halchal\\s+kam|halchal\\s+nahi|kami\\s+hal|halat\\s+nahi)${B_END}`,
      'g'
    ),
    // Internal "nahi/नहीं/नाही" means baby NOT moving (= positive reducedFetalMovement)
    allowInternalNegation: false,
  },
];

// Precompile contiguous symptom phrase matchers sorted longest-first per tag
const SYMPTOM_PATTERNS = Object.entries(SYMPTOM_LEXICON).map(([tag, phrases]) => {
  const sorted = [...phrases].sort((a, b) => b.length - a.length);
  return {
    tag,
    regex: new RegExp(
      `${B_START}(?:${sorted.map(escapeRegex).join('|')})${B_END}`,
      'g'
    ),
  };
});

function charRangeToTokenRange(tokens, start, end) {
  let tokStart = -1;
  let tokEnd = -1;
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].end > start && tokens[i].start < end) {
      if (tokStart === -1) tokStart = i;
      tokEnd = i;
    }
  }
  return [tokStart, tokEnd];
}

function extractSymptoms(normText, tokens, mapState) {
  const rawMatches = [];

  for (const spec of DISCONTINUOUS_SYMPTOMS) {
    for (const m of normText.matchAll(spec.regex)) {
      const start = m.index;
      const end = m.index + m[0].length;
      const [tokStart, tokEnd] = charRangeToTokenRange(tokens, start, end);
      if (tokStart !== -1) {
        rawMatches.push({
          tag: spec.tag,
          start,
          end,
          tokStart,
          tokEnd,
          allowInternalNegation: spec.allowInternalNegation,
        });
      }
    }
  }

  for (const { tag, regex } of SYMPTOM_PATTERNS) {
    for (const m of normText.matchAll(regex)) {
      const start = m.index;
      const end = m.index + m[0].length;
      const [tokStart, tokEnd] = charRangeToTokenRange(tokens, start, end);
      if (tokStart !== -1) {
        rawMatches.push({
          tag,
          start,
          end,
          tokStart,
          tokEnd,
          allowInternalNegation: tag !== 'reducedFetalMovement',
        });
      }
    }
  }

  // Sort by earliest occurrence, then longest span, and deduplicate overlapping spans for same tag
  rawMatches.sort((a, b) => a.start - b.start || b.end - a.end);

  const symptomsSet = new Set();
  const negatedSet = new Set();
  const spans = {};
  let earliestNormStart = null;

  const filtered = [];
  for (const match of rawMatches) {
    const overlapsExisting = filtered.some(
      (prev) =>
        prev.tag === match.tag &&
        match.start < prev.end &&
        match.end > prev.start
    );
    if (!overlapsExisting) {
      filtered.push(match);
    }
  }

  const symptomStartTokens = new Set(filtered.map((m) => m.tokStart));

  for (const match of filtered) {
    if (earliestNormStart === null || match.start < earliestNormStart) {
      earliestNormStart = match.start;
    }

    let isNegated = false;

    // 1. Check explicit pre-modifiers immediately before match ("no bleeding", "बिना सूजन")
    if (match.tokStart > 0 && PRE_NEGATION_WORDS.has(tokens[match.tokStart - 1].text)) {
      isNegated = true;
    }

    // 2. Check internal negation for discontinuous verb-object phrases ("khoon nahi aa raha")
    if (!isNegated && match.allowInternalNegation) {
      for (let i = match.tokStart; i <= match.tokEnd; i++) {
        if (NEGATION_WORDS.has(tokens[i].text)) {
          isNegated = true;
          break;
        }
      }
    }

    // 3. Check up to 3 tokens after the symptom match for negation words
    if (!isNegated) {
      const limit = Math.min(tokens.length - 1, match.tokEnd + 3);
      for (let i = match.tokEnd + 1; i <= limit; i++) {
        const word = tokens[i].text;
        if (CLAUSE_BREAK_WORDS.has(word) || AFFIRMATIVE_COPULA.has(word)) {
          break;
        }
        if (
          i > match.tokEnd &&
          symptomStartTokens.has(i) &&
          !CONJUNCTION_WORDS.has(tokens[i - 1]?.text)
        ) {
          break;
        }
        if (NEGATION_WORDS.has(word)) {
          isNegated = true;
          break;
        }
      }
    }

    if (isNegated) {
      symptomsSet.delete(match.tag);
      negatedSet.add(match.tag);
    } else if (!negatedSet.has(match.tag)) {
      symptomsSet.add(match.tag);
    }

    if (!spans[match.tag]) {
      const origSpan = toOriginalSpan(match.start, match.end, mapState);
      if (origSpan) spans[match.tag] = origSpan;
    }
  }

  return {
    symptoms: [...symptomsSet],
    negated: [...negatedSet],
    spans,
    earliestNormStart,
  };
}

function extractPatientName(normText, tokens, firstEntityStart, mapState) {
  // 1. Explicit "patient ka naam X" / "नाव X" / "नाम X"
  const explicitRegex = new RegExp(
    `${B_START}(?:patient\\s+ka\\s+naam|patient\\s+name|पेशेंट\\s+का\\s+नाम|मरीज\\s+का\\s+नाम|पेशंटचे\\s+नाव|रुग्णाचे\\s+नाव|नाम|नाव|naam|naav)\\s+(?:है\\s+|आहे\\s+|is\\s+)?(.+)$`,
    ''
  );
  const explicitMatch = explicitRegex.exec(normText);
  if (explicitMatch) {
    const tail = explicitMatch[1];
    const tailStart = explicitMatch.index + explicitMatch[0].length - tail.length;
    const candidateTokens = [];
    let endOffset = tailStart;

    for (const m of tail.matchAll(/\S+/g)) {
      const w = m[0];
      const tokStart = tailStart + m.index;
      if (firstEntityStart != null && tokStart >= firstEntityStart && firstEntityStart > tailStart) {
        break;
      }
      if (
        w === 'BP' ||
        w === 'HB' ||
        w === 'MONTH' ||
        w === 'WEEKS' ||
        w === 'BY' ||
        /^\d/.test(w) ||
        ORDINAL_MONTHS[w] ||
        AFFIRMATIVE_COPULA.has(w) ||
        NON_NAME_WORDS.has(w)
      ) {
        break;
      }
      candidateTokens.push(w);
      endOffset = tokStart + w.length;
      if (candidateTokens.length === 3) break;
    }

    if (candidateTokens.length >= 1) {
      return {
        patientName: formatName(candidateTokens),
        confidence: 'high',
        span: toOriginalSpan(tailStart, endOffset, mapState),
      };
    }
  }

  // 2. Positional: 1-3 tokens before the first vital, month, number, or symptom keyword
  const cutoff = firstEntityStart ?? normText.length;
  const prefixTokens = tokens.filter((t) => t.end <= cutoff);
  if (prefixTokens.length === 0) return null;

  // Strip leading non-name words (greetings, pronouns, honorifics)
  let startIdx = 0;
  while (
    startIdx < prefixTokens.length &&
    (NON_NAME_WORDS.has(prefixTokens[startIdx].text) ||
      /^\d/.test(prefixTokens[startIdx].text) ||
      ORDINAL_MONTHS[prefixTokens[startIdx].text])
  ) {
    startIdx++;
  }

  // Strip trailing connectors/particles (को, का, की, के, चे, ला, है, आहे)
  let endIdx = prefixTokens.length - 1;
  while (
    endIdx >= startIdx &&
    TRAILING_NON_NAME_WORDS.has(prefixTokens[endIdx].text)
  ) {
    endIdx--;
  }

  const slice = prefixTokens.slice(startIdx, endIdx + 1);
  if (slice.length < 1 || slice.length > 3) return null;

  // Reject if any remaining token is numeric or a canonical clinical marker
  if (
    slice.some(
      (t) =>
        /^\d/.test(t.text) ||
        t.text === 'BP' ||
        t.text === 'HB' ||
        t.text === 'MONTH' ||
        t.text === 'WEEKS' ||
        ORDINAL_MONTHS[t.text]
    )
  ) {
    return null;
  }

  return {
    patientName: formatName(slice.map((t) => t.text)),
    confidence: 'medium',
    span: toOriginalSpan(slice[0].start, slice[slice.length - 1].end, mapState),
  };
}

/**
 * Extracts structured clinical ANC fields from a raw or normalized transcript.
 * @param {string} input
 */
export function parseTranscript(input) {
  if (!input || typeof input !== 'string') {
    return {
      patientName: null,
      gestationMonth: null,
      gestationWeeks: null,
      systolicBP: null,
      diastolicBP: null,
      hemoglobin: null,
      symptoms: [],
      negated: [],
      confidence: {},
      spans: {},
    };
  }

  const mapState = normalizeWithOffsets(input);
  const normText = mapState.text;
  const tokens = tokenizeWithSpans(normText);

  const bpResult = extractBP(normText, mapState);
  const gestationResult = extractGestation(normText, mapState);
  const hbResult = extractHemoglobin(normText, mapState);
  const symptomResult = extractSymptoms(normText, tokens, mapState);

  const entityStarts = [
    bpResult?.normStart,
    gestationResult.normStart,
    hbResult?.normStart,
    symptomResult.earliestNormStart,
  ].filter((x) => typeof x === 'number');

  // Also stop positional name extraction before any standalone vital token or number
  for (const t of tokens) {
    if (
      t.text === 'BP' ||
      t.text === 'HB' ||
      t.text === 'MONTH' ||
      t.text === 'WEEKS' ||
      /^\d/.test(t.text) ||
      ORDINAL_MONTHS[t.text]
    ) {
      entityStarts.push(t.start);
      break;
    }
  }

  const firstEntityStart =
    entityStarts.length > 0 ? Math.min(...entityStarts) : normText.length;

  const nameResult = extractPatientName(
    normText,
    tokens,
    firstEntityStart,
    mapState
  );

  const confidence = {};
  const spans = { ...symptomResult.spans };

  if (bpResult) {
    confidence.bp = bpResult.confidence;
    if (bpResult.span) spans.bp = bpResult.span;
  }
  if (gestationResult.gestationMonth !== null) {
    confidence.month = gestationResult.confidence;
    if (gestationResult.span) spans.month = gestationResult.span;
  }
  if (hbResult) {
    confidence.hb = hbResult.confidence;
    if (hbResult.span) spans.hb = hbResult.span;
  }
  if (nameResult) {
    confidence.name = nameResult.confidence;
    if (nameResult.span) spans.name = nameResult.span;
  }

  return {
    patientName: nameResult ? nameResult.patientName : null,
    gestationMonth: gestationResult.gestationMonth,
    gestationWeeks: gestationResult.gestationWeeks,
    systolicBP: bpResult ? bpResult.systolicBP : null,
    diastolicBP: bpResult ? bpResult.diastolicBP : null,
    hemoglobin: hbResult ? hbResult.hemoglobin : null,
    symptoms: symptomResult.symptoms,
    negated: symptomResult.negated,
    confidence,
    spans,
  };
}

export const parseMedical = parseTranscript;
export default parseTranscript;
