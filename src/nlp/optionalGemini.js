/**
 * Optional BYOK Gemini clinical entity extraction helper (BRIEF §10).
 *
 * - Key is kept in `sessionStorage` only (cleared on tab close) and never logged.
 * - Used strictly for structured entity extraction; the deterministic local parser
 *   ALWAYS runs first and Gemini only fills fields the local parser missed.
 * - The deterministic clinical rule engine (`riskEngine.js`) ALWAYS decides risk;
 *   the LLM never sets or overrides risk levels.
 * - Degrades cleanly offline, on 5s timeout, or on any API/JSON error.
 */

import { parseTranscript } from './medicalParser.js';

export const GEMINI_CONFIG = {
  model: 'gemini-2.5-flash',
  timeoutMs: 5000,
  apiBase: 'https://generativelanguage.googleapis.com/v1beta/models',
  sessionStorageKey: 'sahara.gemini.key',
};

export const GEMINI_BADGES = {
  UNCONFIGURED: 'API key not set — using Built-in Clinical NLP Engine',
  ACTIVE: 'Gemini-assisted extraction ✓',
  FALLBACK: 'Gemini unavailable — using Built-in Engine',
};

const CANONICAL_SYMPTOMS = new Set([
  'edema',
  'headache',
  'blurredVision',
  'dizziness',
  'bleeding',
  'convulsions',
  'reducedFetalMovement',
  'leakingFluid',
  'severeAbdominalPain',
  'fever',
  'weakness',
  'breathlessness',
]);

export function getGeminiApiKey(explicitKey) {
  if (typeof explicitKey === 'string' && explicitKey.trim()) {
    return explicitKey.trim();
  }
  try {
    if (typeof sessionStorage !== 'undefined') {
      const stored = sessionStorage.getItem(GEMINI_CONFIG.sessionStorageKey);
      return stored ? stored.trim() : '';
    }
  } catch {
    // ignore sessionStorage restrictions
  }
  return '';
}

export function setGeminiApiKey(apiKey) {
  try {
    if (typeof sessionStorage === 'undefined') return false;
    const trimmed = typeof apiKey === 'string' ? apiKey.trim() : '';
    if (!trimmed) {
      sessionStorage.removeItem(GEMINI_CONFIG.sessionStorageKey);
    } else {
      sessionStorage.setItem(GEMINI_CONFIG.sessionStorageKey, trimmed);
    }
    return true;
  } catch {
    return false;
  }
}

export function clearGeminiApiKey() {
  return setGeminiApiKey('');
}

export function getGeminiStatus({ apiKey, unavailable = false } = {}) {
  const key = getGeminiApiKey(apiKey);
  if (!key) {
    return {
      configured: false,
      mode: 'local',
      badge: GEMINI_BADGES.UNCONFIGURED,
    };
  }
  if (unavailable) {
    return {
      configured: true,
      mode: 'fallback',
      badge: GEMINI_BADGES.FALLBACK,
    };
  }
  return {
    configured: true,
    mode: 'gemini',
    badge: GEMINI_BADGES.ACTIVE,
  };
}

function sanitizeNumber(val) {
  if (val == null || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

function sanitizeSymptomList(list) {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.filter((tag) => CANONICAL_SYMPTOMS.has(tag)))];
}

/**
 * Merges Gemini-extracted fields into the local parser output.
 * Local parser fields take precedence; Gemini only fills missing slots.
 */
export function mergeGeminiWithLocal(localParsed, geminiParsed) {
  const local = localParsed || parseTranscript('');
  if (!geminiParsed || typeof geminiParsed !== 'object') {
    return local;
  }

  const gSys = sanitizeNumber(geminiParsed.systolicBP);
  const gDia = sanitizeNumber(geminiParsed.diastolicBP);
  const hasLocalBp = local.systolicBP != null && local.diastolicBP != null;

  const gMonth = sanitizeNumber(geminiParsed.gestationMonth);
  const gWeeks = sanitizeNumber(geminiParsed.gestationWeeks);
  const gHb = sanitizeNumber(geminiParsed.hemoglobin);

  const localNegated = new Set(local.negated || []);
  const localSymptoms = new Set(local.symptoms || []);

  const mergedSymptoms = new Set(local.symptoms || []);
  for (const tag of sanitizeSymptomList(geminiParsed.symptoms)) {
    if (!localNegated.has(tag)) {
      mergedSymptoms.add(tag);
    }
  }

  const mergedNegated = new Set(local.negated || []);
  for (const tag of sanitizeSymptomList(geminiParsed.negated)) {
    if (!localSymptoms.has(tag) && !mergedSymptoms.has(tag)) {
      mergedNegated.add(tag);
    }
  }

  const gName =
    typeof geminiParsed.patientName === 'string' && geminiParsed.patientName.trim()
      ? geminiParsed.patientName.trim()
      : null;

  return {
    ...local,
    patientName: local.patientName || gName,
    gestationMonth:
      local.gestationMonth != null
        ? local.gestationMonth
        : gMonth != null
          ? Math.round(gMonth)
          : null,
    gestationWeeks:
      local.gestationWeeks != null
        ? local.gestationWeeks
        : gWeeks != null
          ? Math.round(gWeeks)
          : null,
    systolicBP: hasLocalBp ? local.systolicBP : gSys,
    diastolicBP: hasLocalBp ? local.diastolicBP : gDia,
    hemoglobin: local.hemoglobin != null ? local.hemoglobin : gHb,
    symptoms: [...mergedSymptoms],
    negated: [...mergedNegated],
  };
}

function buildExtractionPrompt(transcript) {
  return [
    'Extract structured antenatal care (ANC) clinical fields from the Hindi/Marathi/Hinglish ASHA transcript.',
    'Return ONLY valid JSON matching this exact schema (no risk level, no diagnosis):',
    '{',
    '  "patientName": string | null,',
    '  "gestationMonth": number | null,',
    '  "gestationWeeks": number | null,',
    '  "systolicBP": number | null,',
    '  "diastolicBP": number | null,',
    '  "hemoglobin": number | null,',
    '  "symptoms": string[],',
    '  "negated": string[]',
    '}',
    'Allowed symptom/negated tags ONLY:',
    'edema, headache, blurredVision, dizziness, bleeding, convulsions, reducedFetalMovement, leakingFluid, severeAbdominalPain, fever, weakness, breathlessness.',
    `Transcript: ${transcript}`,
  ].join('\n');
}

/**
 * Runs the built-in local parser and optionally enriches missing fields using
 * Gemini BYOK with a strict 5s timeout and safe offline fallback.
 */
export async function extractWithGemini(transcript, options = {}) {
  const localParsed = parseTranscript(transcript);
  const apiKey = getGeminiApiKey(options.apiKey);

  if (!apiKey) {
    return {
      parsed: localParsed,
      localParsed,
      usedGemini: false,
      source: 'local',
      badge: GEMINI_BADGES.UNCONFIGURED,
      toast: null,
    };
  }

  const isOffline =
    typeof options.isOnline === 'boolean'
      ? !options.isOnline
      : typeof navigator !== 'undefined' && navigator.onLine === false;

  const fetchImpl =
    options.fetchImpl ?? (typeof fetch === 'function' ? fetch : null);

  if (isOffline || !fetchImpl || !transcript || !String(transcript).trim()) {
    return {
      parsed: localParsed,
      localParsed,
      usedGemini: false,
      source: 'local',
      badge: GEMINI_BADGES.FALLBACK,
      toast: isOffline ? GEMINI_BADGES.FALLBACK : null,
    };
  }

  const timeoutMs = options.timeoutMs ?? GEMINI_CONFIG.timeoutMs;
  const controller =
    typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => controller.abort(), timeoutMs)
    : null;

  try {
    const endpoint = `${GEMINI_CONFIG.apiBase}/${GEMINI_CONFIG.model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller?.signal,
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [{ text: buildExtractionPrompt(transcript) }],
          },
        ],
        generationConfig: {
          temperature: 0,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!response.ok) {
      return {
        parsed: localParsed,
        localParsed,
        usedGemini: false,
        source: 'local',
        badge: GEMINI_BADGES.FALLBACK,
        toast: GEMINI_BADGES.FALLBACK,
        error: `HTTP ${response.status}`,
      };
    }

    const payload = await response.json();
    const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const cleanedJson = rawText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    if (!cleanedJson) {
      return {
        parsed: localParsed,
        localParsed,
        usedGemini: false,
        source: 'local',
        badge: GEMINI_BADGES.FALLBACK,
        toast: GEMINI_BADGES.FALLBACK,
      };
    }

    const geminiParsed = JSON.parse(cleanedJson);
    const merged = mergeGeminiWithLocal(localParsed, geminiParsed);

    return {
      parsed: merged,
      localParsed,
      geminiParsed,
      usedGemini: true,
      source: 'gemini+local',
      badge: GEMINI_BADGES.ACTIVE,
      toast: null,
    };
  } catch (err) {
    return {
      parsed: localParsed,
      localParsed,
      usedGemini: false,
      source: 'local',
      badge: GEMINI_BADGES.FALLBACK,
      toast: GEMINI_BADGES.FALLBACK,
      error: err?.name === 'AbortError' ? 'timeout' : err?.message || 'error',
    };
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

export default extractWithGemini;
