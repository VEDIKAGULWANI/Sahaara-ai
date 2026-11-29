/**
 * Unified ASR provider factory (BRIEF §3.0).
 * Exposes `createAsr(providerName, options)` so the rest of the application
 * talks exclusively to one consistent interface (`start`, `stop`, `onInterim`,
 * `onFinal`, `onError`, `setLang`, `setContinuous`, `isSupported`, `destroy`).
 */

import { createGnaniAsr, isGnaniConfigured } from './gnani.js';
import {
  SUPPORTED_SPEECH_LANGS,
  UNSUPPORTED_BANNER_MESSAGE,
  createWebSpeechAsr,
  isWebSpeechSupported,
  normalizeSpeechLang,
} from './webSpeech.js';

export const ASR_PROVIDERS = {
  WEB_SPEECH: 'webspeech',
  GNANI: 'gnani',
};

function normalizeProviderName(name) {
  if (!name || typeof name !== 'string') return ASR_PROVIDERS.WEB_SPEECH;
  const lower = name.trim().toLowerCase();
  if (lower === 'gnani' || lower === 'gnani-ai') return ASR_PROVIDERS.GNANI;
  return ASR_PROVIDERS.WEB_SPEECH;
}

/**
 * Creates a unified ASR adapter instance.
 * When `'gnani'` is requested without an API key and `allowFallback !== false`,
 * cleanly falls back to browser Web Speech API and annotates fallback metadata.
 */
export function createAsr(providerName = ASR_PROVIDERS.WEB_SPEECH, options = {}) {
  const requestedProvider = normalizeProviderName(providerName);

  if (requestedProvider === ASR_PROVIDERS.GNANI) {
    if (isGnaniConfigured(options)) {
      const adapter = createGnaniAsr(options);
      return Object.assign(adapter, {
        requestedProvider,
        activeProvider: ASR_PROVIDERS.GNANI,
        fallbackUsed: false,
        fallbackReason: null,
      });
    }

    if (options.allowFallback !== false) {
      const fallbackAdapter = createWebSpeechAsr(options);
      return Object.assign(fallbackAdapter, {
        requestedProvider,
        activeProvider: ASR_PROVIDERS.WEB_SPEECH,
        fallbackUsed: true,
        fallbackReason: 'Gnani API key not configured — using Web Speech API',
      });
    }

    const strictGnani = createGnaniAsr(options);
    return Object.assign(strictGnani, {
      requestedProvider,
      activeProvider: ASR_PROVIDERS.GNANI,
      fallbackUsed: false,
      fallbackReason: null,
    });
  }

  const webAdapter = createWebSpeechAsr(options);
  return Object.assign(webAdapter, {
    requestedProvider,
    activeProvider: ASR_PROVIDERS.WEB_SPEECH,
    fallbackUsed: false,
    fallbackReason: null,
  });
}

export function getAsrCapabilities(options = {}) {
  const webSpeechSupported = isWebSpeechSupported();
  const gnaniConfigured = isGnaniConfigured(options);
  return {
    webSpeechSupported,
    gnaniConfigured,
    supportedLanguages: SUPPORTED_SPEECH_LANGS,
    bannerMessage: webSpeechSupported ? null : UNSUPPORTED_BANNER_MESSAGE,
  };
}

export {
  SUPPORTED_SPEECH_LANGS,
  UNSUPPORTED_BANNER_MESSAGE,
  isWebSpeechSupported,
  isGnaniConfigured,
  normalizeSpeechLang,
  createWebSpeechAsr,
  createGnaniAsr,
};

export default createAsr;
