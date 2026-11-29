/**
 * Gnani.ai Indic Speech-to-Text adapter (BRIEF §3.0).
 *
 * Production plan:
 * - Rural Maharashtra ASHA home visits often have background household noise,
 *   code-switched Hindi/Marathi accents, and low-end phone microphones where
 *   Gnani.ai's Vachana streaming Indic STT outperforms browser Web Speech.
 * - In production, audio chunks (16 kHz mono PCM / WebM-Opus via MediaRecorder)
 *   are streamed over WebSocket or posted per turn to Gnani's STT endpoint using
 *   a short-lived server-issued token (never an embedded long-lived secret).
 * - When no Gnani API key / token is configured (zero-key hackathon mode),
 *   `isGnaniConfigured()` returns false so `createAsr('gnani')` cleanly falls
 *   back to the zero-key Web Speech API adapter, while direct unconfigured
 *   `createGnaniAsr().start()` throws `"Not configured"` as documented in §3.0.
 */

import { normalizeSpeechLang } from './webSpeech.js';

export const GNANI_CONFIG = {
  endpoint: 'https://asr.gnani.ai/v1/speech:recognize',
  supportedLanguages: ['hi-IN', 'mr-IN'],
  sampleRateHertz: 16000,
  timeoutMs: 8000,
  sessionStorageKey: 'sahara.gnani.key',
};

export function getGnaniApiKey(options = {}) {
  if (typeof options.apiKey === 'string' && options.apiKey.trim()) {
    return options.apiKey.trim();
  }
  if (typeof options.token === 'string' && options.token.trim()) {
    return options.token.trim();
  }
  try {
    if (typeof sessionStorage !== 'undefined') {
      const stored = sessionStorage.getItem(GNANI_CONFIG.sessionStorageKey);
      if (stored && stored.trim()) return stored.trim();
    }
  } catch {
    // ignore storage access errors
  }
  try {
    if (typeof import.meta !== 'undefined' && import.meta.env?.VITE_GNANI_API_KEY) {
      return String(import.meta.env.VITE_GNANI_API_KEY).trim();
    }
  } catch {
    // ignore env lookup errors
  }
  return '';
}

export function isGnaniConfigured(options = {}) {
  return Boolean(getGnaniApiKey(options));
}

/**
 * Creates a Gnani.ai ASR provider implementing the unified ASR interface.
 * Throws `"Not configured"` if started without an API key unless `allowUnconfiguredError: false`
 * is passed (in which case it emits an error event instead).
 */
export function createGnaniAsr(options = {}) {
  let currentLang = normalizeSpeechLang(options.lang || 'hi-IN');
  let continuous = options.continuous ?? true;
  const endpoint = options.endpoint || GNANI_CONFIG.endpoint;
  const fetchImpl = options.fetchImpl ?? (typeof fetch === 'function' ? fetch : null);

  const interimListeners = new Set();
  const finalListeners = new Set();
  const errorListeners = new Set();
  const statusListeners = new Set();

  let active = false;
  let mediaRecorder = null;
  let mediaStream = null;
  let audioChunks = [];

  const emitStatus = (status) => {
    for (const cb of statusListeners) cb(status);
  };

  const emitError = (payload) => {
    for (const cb of errorListeners) cb(payload);
  };

  const emitFinal = (segment) => {
    for (const cb of finalListeners) cb(segment);
  };

  const cleanupMedia = () => {
    if (mediaStream && typeof mediaStream.getTracks === 'function') {
      for (const track of mediaStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore track cleanup error
        }
      }
    }
    mediaStream = null;
    mediaRecorder = null;
    audioChunks = [];
  };

  const transcribeRecordedChunks = async (apiKey) => {
    if (!fetchImpl || audioChunks.length === 0) return;

    const blob = new Blob(audioChunks, { type: 'audio/webm' });
    const formData = new FormData();
    formData.append('audio', blob, 'visit.webm');
    formData.append('language', currentLang);
    formData.append('sampleRate', String(GNANI_CONFIG.sampleRateHertz));

    const controller =
      typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller
      ? setTimeout(() => controller.abort(), GNANI_CONFIG.timeoutMs)
      : null;

    try {
      const response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
        body: formData,
        signal: controller?.signal,
      });

      if (!response.ok) {
        emitError({
          code: 'gnani-http-error',
          message: `Gnani STT request failed (${response.status}). Falling back to built-in/manual input.`,
          recoverable: true,
        });
        return;
      }

      const data = await response.json();
      const text = (data?.transcript || data?.text || '').trim();
      if (text) {
        const confidence =
          typeof data?.confidence === 'number' && data.confidence > 0
            ? data.confidence
            : null;
        emitFinal({
          text,
          confidence,
          isFinal: true,
          t: Date.now(),
          lang: currentLang,
          provider: 'gnani',
        });
      }
    } catch (err) {
      emitError({
        code: 'network',
        message: 'Gnani STT network error — use Web Speech or type below.',
        recoverable: true,
        raw: err,
      });
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  };

  return {
    providerName: 'gnani',

    isSupported() {
      const hasMedia =
        typeof navigator !== 'undefined' &&
        Boolean(navigator.mediaDevices?.getUserMedia) &&
        typeof MediaRecorder !== 'undefined';
      return isGnaniConfigured(options) && hasMedia;
    },

    isConfigured() {
      return isGnaniConfigured(options);
    },

    getLang() {
      return currentLang;
    },

    setLang(lang) {
      currentLang = normalizeSpeechLang(lang);
    },

    setContinuous(nextContinuous) {
      continuous = Boolean(nextContinuous);
    },

    async start(startOpts = {}) {
      if (startOpts.lang) {
        currentLang = normalizeSpeechLang(startOpts.lang);
      }
      if (typeof startOpts.continuous === 'boolean') {
        continuous = startOpts.continuous;
      }

      const apiKey = getGnaniApiKey(options);
      if (!apiKey) {
        const errPayload = {
          code: 'not-configured',
          message: 'Not configured',
          recoverable: true,
        };
        emitStatus('error');
        emitError(errPayload);
        if (options.throwOnUnconfigured !== false) {
          throw new Error('Not configured');
        }
        return false;
      }

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === 'undefined'
      ) {
        emitStatus('error');
        emitError({
          code: 'unsupported',
          message: 'Audio capture not supported in this browser.',
          recoverable: false,
        });
        return false;
      }

      try {
        mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        audioChunks = [];
        mediaRecorder = new MediaRecorder(mediaStream);
        active = true;

        mediaRecorder.ondataavailable = (event) => {
          if (event.data && event.data.size > 0) {
            audioChunks.push(event.data);
          }
        };

        mediaRecorder.onstop = async () => {
          const chunksCopy = [...audioChunks];
          cleanupMedia();
          if (chunksCopy.length > 0) {
            audioChunks = chunksCopy;
            await transcribeRecordedChunks(apiKey);
            audioChunks = [];
          }
          emitStatus('stopped');
        };

        mediaRecorder.start(continuous ? 2000 : undefined);
        emitStatus('listening');
        return true;
      } catch (err) {
        active = false;
        cleanupMedia();
        emitStatus('error');
        emitError({
          code: err?.name === 'NotAllowedError' ? 'not-allowed' : 'audio-capture',
          message: 'Microphone permission or capture error for Gnani STT.',
          recoverable: false,
          raw: err,
        });
        return false;
      }
    },

    stop() {
      active = false;
      if (mediaRecorder && mediaRecorder.state !== 'inactive') {
        try {
          mediaRecorder.stop();
          return;
        } catch {
          // ignore
        }
      }
      cleanupMedia();
      emitStatus('stopped');
    },

    abort() {
      active = false;
      audioChunks = [];
      if (mediaRecorder && mediaRecorder.state !== 'inactive') {
        try {
          mediaRecorder.stop();
        } catch {
          // ignore
        }
      }
      cleanupMedia();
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
    },
  };
}

export default createGnaniAsr;
