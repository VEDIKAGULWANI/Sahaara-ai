/**
 * Browser Web Speech API ASR adapter (zero-key, client-side STT).
 * Supports Devanagari Hindi (`hi-IN`) and Marathi (`mr-IN`), continuous
 * visit dictation with auto-restart, interim transcripts, and graceful
 * unsupported / permission / network error handling (BRIEF §3.0 & §3.1).
 */

export const SUPPORTED_SPEECH_LANGS = ['hi-IN', 'mr-IN'];

export const UNSUPPORTED_BANNER_MESSAGE =
  'Voice input not supported in this browser — use samples or type below';

export const WEB_SPEECH_ERROR_MESSAGES = {
  unsupported: UNSUPPORTED_BANNER_MESSAGE,
  'not-allowed':
    'Microphone permission denied. Please allow microphone access in your browser settings or type below.',
  'service-not-allowed':
    'Speech recognition service is blocked by browser permissions. Please allow mic access or type below.',
  'no-speech':
    'No speech detected. Please speak closer to the microphone and try again.',
  network:
    'Speech recognition requires an internet connection. Use sample transcripts or type below.',
  'audio-capture':
    'No working microphone found. Check your device microphone or type below.',
  aborted: 'Voice listening stopped.',
  unknown: 'Voice input encountered an error. Please retry or type below.',
};

const FATAL_ERRORS = new Set([
  'unsupported',
  'not-allowed',
  'service-not-allowed',
  'audio-capture',
  'network',
]);

/**
 * Normalizes short or BCP-47 language tags to `hi-IN` or `mr-IN`.
 */
export function normalizeSpeechLang(lang) {
  if (!lang || typeof lang !== 'string') return 'hi-IN';
  const lower = lang.trim().toLowerCase();
  if (lower === 'mr' || lower === 'mr-in' || lower.startsWith('mr')) {
    return 'mr-IN';
  }
  return 'hi-IN';
}

export function getSpeechRecognitionCtor(win = typeof window !== 'undefined' ? window : null) {
  if (!win) return null;
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function isWebSpeechSupported(win = typeof window !== 'undefined' ? window : null) {
  return Boolean(getSpeechRecognitionCtor(win));
}

function buildErrorPayload(code, raw) {
  const normalizedCode = WEB_SPEECH_ERROR_MESSAGES[code] ? code : 'unknown';
  return {
    code: normalizedCode,
    message: WEB_SPEECH_ERROR_MESSAGES[normalizedCode],
    recoverable: !FATAL_ERRORS.has(normalizedCode),
    raw: raw ?? null,
  };
}

/**
 * Creates a Web Speech API ASR provider implementing the unified ASR interface:
 * `{ start, stop, abort, setLang, setContinuous, isSupported, onInterim, onFinal, onError, onStatusChange, destroy }`
 */
export function createWebSpeechAsr(options = {}) {
  const win = options.window ?? (typeof window !== 'undefined' ? window : null);
  const RecognitionCtor = options.SpeechRecognition ?? getSpeechRecognitionCtor(win);

  let currentLang = normalizeSpeechLang(options.lang || 'hi-IN');
  let continuous = options.continuous ?? true;
  let interimResults = options.interimResults ?? true;
  let maxAlternatives = options.maxAlternatives ?? 1;

  const interimListeners = new Set();
  const finalListeners = new Set();
  const errorListeners = new Set();
  const statusListeners = new Set();

  let recognition = null;
  let active = false;
  let manualStop = false;
  let restartTimer = null;
  let consecutiveQuickEnds = 0;
  let lastStartAt = 0;

  const emitStatus = (status) => {
    for (const cb of statusListeners) cb(status);
  };

  const emitInterim = (text) => {
    for (const cb of interimListeners) cb(text);
  };

  const emitFinal = (segment) => {
    for (const cb of finalListeners) cb(segment);
  };

  const emitError = (errPayload) => {
    for (const cb of errorListeners) cb(errPayload);
  };

  const clearRestartTimer = () => {
    if (restartTimer !== null) {
      clearTimeout(restartTimer);
      restartTimer = null;
    }
  };

  const attachAndStart = () => {
    if (!RecognitionCtor) {
      active = false;
      emitStatus('error');
      emitError(buildErrorPayload('unsupported'));
      return false;
    }

    clearRestartTimer();

    try {
      const instance = new RecognitionCtor();
      instance.lang = currentLang;
      instance.continuous = Boolean(continuous);
      instance.interimResults = Boolean(interimResults);
      instance.maxAlternatives = maxAlternatives;

      instance.onstart = () => {
        lastStartAt = Date.now();
        emitStatus('listening');
      };

      instance.onresult = (event) => {
        consecutiveQuickEnds = 0;
        let interimText = '';
        const startIdx = typeof event.resultIndex === 'number' ? event.resultIndex : 0;
        const results = event.results || [];

        for (let i = startIdx; i < results.length; i++) {
          const result = results[i];
          const primary = result?.[0];
          const transcript = primary?.transcript ? String(primary.transcript) : '';
          if (!transcript) continue;

          if (result.isFinal) {
            const trimmed = transcript.trim();
            if (trimmed) {
              // Confidence 0 or undefined is treated as unknown per BRIEF §3.1
              const rawConf = primary?.confidence;
              const confidence =
                typeof rawConf === 'number' && Number.isFinite(rawConf) && rawConf > 0
                  ? rawConf
                  : null;
              emitFinal({
                text: trimmed,
                confidence,
                isFinal: true,
                t: Date.now(),
                lang: currentLang,
              });
            }
          } else {
            interimText += `${transcript} `;
          }
        }

        emitInterim(interimText.trim());
      };

      instance.onerror = (event) => {
        const code = event?.error || 'unknown';
        if (code === 'aborted' && manualStop) {
          return;
        }

        const payload = buildErrorPayload(code, event);
        if (!payload.recoverable) {
          active = false;
          manualStop = true;
          clearRestartTimer();
          emitStatus('error');
        }
        emitError(payload);
      };

      instance.onend = () => {
        emitInterim('');
        const elapsed = Date.now() - lastStartAt;

        // Chrome stops continuous sessions after silence; restart while active
        if (active && !manualStop && continuous) {
          if (elapsed < 250) {
            consecutiveQuickEnds += 1;
          } else {
            consecutiveQuickEnds = 0;
          }

          if (consecutiveQuickEnds >= 5) {
            active = false;
            emitStatus('stopped');
            return;
          }

          const delay = consecutiveQuickEnds > 0 ? 300 : 120;
          restartTimer = setTimeout(() => {
            if (active && !manualStop) {
              attachAndStart();
            }
          }, delay);
          return;
        }

        active = false;
        emitStatus('stopped');
      };

      recognition = instance;
      instance.start();
      return true;
    } catch (err) {
      active = false;
      emitStatus('error');
      emitError(buildErrorPayload(err?.name === 'NotAllowedError' ? 'not-allowed' : 'unknown', err));
      return false;
    }
  };

  return {
    providerName: 'webspeech',

    isSupported() {
      return Boolean(RecognitionCtor);
    },

    getLang() {
      return currentLang;
    },

    setLang(lang) {
      currentLang = normalizeSpeechLang(lang);
      if (recognition) {
        recognition.lang = currentLang;
      }
    },

    setContinuous(nextContinuous) {
      continuous = Boolean(nextContinuous);
    },

    start(startOpts = {}) {
      if (startOpts.lang) {
        currentLang = normalizeSpeechLang(startOpts.lang);
      }
      if (typeof startOpts.continuous === 'boolean') {
        continuous = startOpts.continuous;
      }
      if (typeof startOpts.interimResults === 'boolean') {
        interimResults = startOpts.interimResults;
      }

      if (!RecognitionCtor) {
        active = false;
        emitStatus('error');
        emitError(buildErrorPayload('unsupported'));
        return false;
      }

      if (recognition && active) {
        try {
          manualStop = true;
          recognition.abort();
        } catch {
          // ignore abort errors during restart
        }
      }

      manualStop = false;
      active = true;
      consecutiveQuickEnds = 0;
      return attachAndStart();
    },

    stop() {
      manualStop = true;
      active = false;
      clearRestartTimer();
      emitInterim('');
      if (recognition) {
        try {
          recognition.stop();
        } catch {
          // ignore stop errors when already inactive
        }
      }
      emitStatus('stopped');
    },

    abort() {
      manualStop = true;
      active = false;
      clearRestartTimer();
      emitInterim('');
      if (recognition) {
        try {
          recognition.abort();
        } catch {
          // ignore abort errors
        }
      }
      emitStatus('stopped');
    },

    onInterim(cb) {
      if (typeof cb === 'function') interimListeners.add(cb);
      return () => interimListeners.delete(cb);
    },

    onFinal(cb) {
      if (typeof cb === 'function') finalListeners.add(cb);
      return () => finalListeners.delete(cb);
    },

    onError(cb) {
      if (typeof cb === 'function') errorListeners.add(cb);
      return () => errorListeners.delete(cb);
    },

    onStatusChange(cb) {
      if (typeof cb === 'function') statusListeners.add(cb);
      return () => statusListeners.delete(cb);
    },

    destroy() {
      this.abort();
      interimListeners.clear();
      finalListeners.clear();
      errorListeners.clear();
      statusListeners.clear();
      recognition = null;
    },
  };
}

export default createWebSpeechAsr;
