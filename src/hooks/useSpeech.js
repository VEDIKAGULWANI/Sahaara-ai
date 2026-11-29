import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ASR_PROVIDERS,
  UNSUPPORTED_BANNER_MESSAGE,
  createAsr,
  normalizeSpeechLang,
} from '../asr/index.js';

export const SPEECH_LANGS = {
  hi: 'hi-IN',
  mr: 'mr-IN',
};

export function toShortLang(lang) {
  return normalizeSpeechLang(lang) === 'mr-IN' ? 'mr' : 'hi';
}

export function toBcp47Lang(lang) {
  return normalizeSpeechLang(lang);
}

/**
 * Selects the best available SpeechSynthesis voice per BRIEF §3.2:
 * 1. Exact BCP-47 match (`hi-IN` / `mr-IN`)
 * 2. Same language prefix (`mr` / `hi`)
 * 3. `hi-IN` / `hi` fallback when `mr-IN` voice is missing (Devanagari scripts stay intelligible)
 * 4. Null (text-only mode)
 */
export function selectBestTtsVoice(voices = [], targetLang = 'hi-IN') {
  const normalizedTarget = normalizeSpeechLang(targetLang);
  const targetLower = normalizedTarget.toLowerCase();
  const prefix = targetLower.split('-')[0];

  if (!Array.isArray(voices) || voices.length === 0) {
    return {
      voice: null,
      mode: 'text-only',
      fallbackUsed: false,
      notice: 'No speech synthesis voice available — showing text guidance.',
    };
  }

  const normalizeVoiceLang = (vLang) =>
    String(vLang || '').trim().replace(/_/g, '-').toLowerCase();

  // 1. Exact lang match
  const exact = voices.find((v) => normalizeVoiceLang(v.lang) === targetLower);
  if (exact) {
    return {
      voice: exact,
      mode: 'exact',
      fallbackUsed: false,
      notice: null,
    };
  }

  // 2. Same language prefix
  const samePrefix = voices.find((v) =>
    normalizeVoiceLang(v.lang).startsWith(`${prefix}-`) ||
    normalizeVoiceLang(v.lang) === prefix
  );
  if (samePrefix) {
    return {
      voice: samePrefix,
      mode: 'prefix',
      fallbackUsed: false,
      notice: null,
    };
  }

  // 3. Fallback to Hindi voice for Marathi (Devanagari script)
  if (prefix === 'mr') {
    const hiExact = voices.find((v) => normalizeVoiceLang(v.lang) === 'hi-in');
    const hiPrefix =
      hiExact ||
      voices.find((v) => {
        const vl = normalizeVoiceLang(v.lang);
        return vl === 'hi' || vl.startsWith('hi-');
      });

    if (hiPrefix) {
      return {
        voice: hiPrefix,
        mode: 'hi-fallback',
        fallbackUsed: true,
        notice: 'Marathi TTS voice not installed — using Hindi voice for Devanagari script.',
      };
    }
  }

  // 4. Text-only fallback
  return {
    voice: null,
    mode: 'text-only',
    fallbackUsed: true,
    notice: 'Hindi/Marathi voice not available — text-only mode active.',
  };
}

/**
 * React hook wrapping unified ASR + Web SpeechSynthesis TTS + language toggle (hi-IN / mr-IN).
 */
export function useSpeech(options = {}) {
  const {
    initialLang = 'hi',
    provider = ASR_PROVIDERS.WEB_SPEECH,
    asrOptions = {},
    onSegment,
    onError,
  } = options;

  const [speechLang, setSpeechLangState] = useState(() => normalizeSpeechLang(initialLang));
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [segments, setSegments] = useState([]);
  const [error, setError] = useState(null);
  const [voices, setVoices] = useState(() => {
    if (typeof window !== 'undefined' && window.speechSynthesis?.getVoices) {
      return window.speechSynthesis.getVoices();
    }
    return [];
  });

  const onSegmentRef = useRef(onSegment);
  const onErrorRef = useRef(onError);
  onSegmentRef.current = onSegment;
  onErrorRef.current = onError;

  const sampleTimersRef = useRef([]);
  const speakResolveRef = useRef(null);

  const asrRef = useRef(null);
  if (!asrRef.current) {
    asrRef.current = createAsr(provider, {
      ...asrOptions,
      lang: speechLang,
    });
  }

  const sttSupported = Boolean(asrRef.current?.isSupported());
  const ttsSupported =
    typeof window !== 'undefined' &&
    typeof window.speechSynthesis !== 'undefined' &&
    typeof window.SpeechSynthesisUtterance !== 'undefined';

  // Async voice loading (BRIEF §3.2)
  useEffect(() => {
    if (!ttsSupported) return undefined;
    const synth = window.speechSynthesis;

    const refreshVoices = () => {
      try {
        const loaded = synth.getVoices();
        if (Array.isArray(loaded)) {
          setVoices(loaded);
        }
      } catch {
        // ignore voice enumeration errors
      }
    };

    refreshVoices();
    if (typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', refreshVoices);
      return () => synth.removeEventListener('voiceschanged', refreshVoices);
    }
    synth.onvoiceschanged = refreshVoices;
    return () => {
      if (synth.onvoiceschanged === refreshVoices) {
        synth.onvoiceschanged = null;
      }
    };
  }, [ttsSupported]);

  // Wire ASR callbacks and clean up on unmount
  useEffect(() => {
    const asr = asrRef.current;
    if (!asr) return undefined;

    const unsubInterim = asr.onInterim((text) => {
      setInterimTranscript(text || '');
    });

    const unsubFinal = asr.onFinal((segment) => {
      const normalizedSeg = {
        text: segment.text,
        confidence: segment.confidence ?? null,
        t: segment.t ?? Date.now(),
        isFinal: true,
        lang: segment.lang || speechLang,
      };
      setSegments((prev) => [...prev, normalizedSeg]);
      setInterimTranscript('');
      onSegmentRef.current?.(normalizedSeg);
    });

    const unsubError = asr.onError((errPayload) => {
      setError(errPayload);
      if (!errPayload?.recoverable) {
        setIsListening(false);
      }
      onErrorRef.current?.(errPayload);
    });

    const unsubStatus = asr.onStatusChange((status) => {
      if (status === 'listening') {
        setIsListening(true);
      } else if (status === 'stopped' || status === 'error') {
        setIsListening(false);
      }
    });

    return () => {
      unsubInterim();
      unsubFinal();
      unsubError();
      unsubStatus();
      asr.destroy();
      for (const timer of sampleTimersRef.current) {
        clearTimeout(timer);
      }
      sampleTimersRef.current = [];
      if (ttsSupported) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lang = toShortLang(speechLang);

  const voiceSelection = useMemo(
    () => (ttsSupported ? selectBestTtsVoice(voices, speechLang) : {
      voice: null,
      mode: 'text-only',
      fallbackUsed: true,
      notice: 'Speech synthesis unavailable — text-only mode active.',
    }),
    [ttsSupported, voices, speechLang]
  );

  const setLang = useCallback((nextLang) => {
    const bcp47 = normalizeSpeechLang(nextLang);
    setSpeechLangState(bcp47);
    asrRef.current?.setLang(bcp47);
  }, []);

  const toggleLang = useCallback(() => {
    setSpeechLangState((prev) => {
      const next = prev === 'mr-IN' ? 'hi-IN' : 'mr-IN';
      asrRef.current?.setLang(next);
      return next;
    });
  }, []);

  const cancelSpeaking = useCallback(() => {
    if (ttsSupported) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore cancel errors
      }
    }
    setIsSpeaking(false);
    if (speakResolveRef.current) {
      const resolve = speakResolveRef.current;
      speakResolveRef.current = null;
      resolve({ cancelled: true });
    }
  }, [ttsSupported]);

  const speak = useCallback(
    (text, speakOpts = {}) => {
      const content = typeof text === 'string' ? text.trim() : '';
      cancelSpeaking();

      if (!content || !ttsSupported) {
        return Promise.resolve({ spoken: false, textOnly: true });
      }

      const targetLang = normalizeSpeechLang(speakOpts.lang || speechLang);
      const selection = selectBestTtsVoice(voices, targetLang);
      if (!selection.voice && voices.length > 0 && selection.mode === 'text-only') {
        return Promise.resolve({ spoken: false, textOnly: true });
      }

      return new Promise((resolve) => {
        speakResolveRef.current = resolve;

        try {
          const utterance = new window.SpeechSynthesisUtterance(content);
          utterance.lang = selection.voice?.lang || targetLang;
          if (selection.voice) {
            utterance.voice = selection.voice;
          }
          utterance.rate = speakOpts.rate ?? 0.95;
          utterance.pitch = speakOpts.pitch ?? 1.0;

          let settled = false;
          const finish = (outcome) => {
            if (settled) return;
            settled = true;
            clearTimeout(safetyTimer);
            setIsSpeaking(false);
            if (speakResolveRef.current === resolve) {
              speakResolveRef.current = null;
            }
            resolve(outcome);
          };

          // Guard against browsers where SpeechSynthesisUtterance never fires onend
          const estimatedMs = Math.max(4000, Math.min(25000, content.length * 110));
          const safetyTimer = setTimeout(() => {
            finish({ spoken: true, timedOut: true });
          }, estimatedMs);

          utterance.onstart = () => {
            setIsSpeaking(true);
          };
          utterance.onend = () => {
            finish({ spoken: true, cancelled: false });
          };
          utterance.onerror = (evt) => {
            finish({ spoken: false, error: evt?.error || 'tts-error' });
          };

          setIsSpeaking(true);
          window.speechSynthesis.speak(utterance);
        } catch (err) {
          setIsSpeaking(false);
          if (speakResolveRef.current === resolve) {
            speakResolveRef.current = null;
          }
          resolve({ spoken: false, error: err?.message || 'tts-failed' });
        }
      });
    },
    [cancelSpeaking, speechLang, ttsSupported, voices]
  );

  const startListening = useCallback(
    (listenOpts = {}) => {
      cancelSpeaking();
      setError(null);
      const targetLang = normalizeSpeechLang(listenOpts.lang || speechLang);
      const started = asrRef.current?.start({
        lang: targetLang,
        continuous: listenOpts.continuous ?? true,
        interimResults: listenOpts.interimResults ?? true,
      });
      if (started) {
        setIsListening(true);
      }
      return Boolean(started);
    },
    [cancelSpeaking, speechLang]
  );

  const stopListening = useCallback(() => {
    asrRef.current?.stop();
    setIsListening(false);
    setInterimTranscript('');
  }, []);

  /**
   * Speaks prompt first, waits for TTS `onend`, then starts listening so the mic
   * never captures the app's own voice output (BRIEF §3.2).
   */
  const speakThenListen = useCallback(
    async (text, listenOpts = {}) => {
      stopListening();
      await speak(text, { lang: listenOpts.lang || speechLang });
      return startListening(listenOpts);
    },
    [speak, speechLang, startListening, stopListening]
  );

  const resetTranscript = useCallback(() => {
    setSegments([]);
    setInterimTranscript('');
    setError(null);
  }, []);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  /**
   * Injects a single transcript segment (e.g. from "Type instead" input) into the
   * exact same pipeline as real ASR output (BRIEF §3.3).
   */
  const pushSegment = useCallback(
    (segmentOrText) => {
      const payload =
        typeof segmentOrText === 'string'
          ? { text: segmentOrText.trim(), confidence: null, t: Date.now() }
          : {
              text: String(segmentOrText?.text || '').trim(),
              confidence: segmentOrText?.confidence ?? null,
              t: segmentOrText?.t ?? Date.now(),
            };
      if (!payload.text) return null;

      const normalizedSeg = {
        ...payload,
        isFinal: true,
        lang: speechLang,
      };
      setSegments((prev) => [...prev, normalizedSeg]);
      onSegmentRef.current?.(normalizedSeg);
      return normalizedSeg;
    },
    [speechLang]
  );

  const stopSampleStream = useCallback(() => {
    for (const timer of sampleTimersRef.current) {
      clearTimeout(timer);
    }
    sampleTimersRef.current = [];
  }, []);

  /**
   * Streams sample conversation segments with ~400 ms gaps through the identical
   * ASR segment callback pipeline (BRIEF §3.3).
   */
  const streamSampleSegments = useCallback(
    (sampleSegments = [], streamOpts = {}) => {
      stopSampleStream();
      const intervalMs = streamOpts.intervalMs ?? 400;
      const baseTime = Date.now();

      return new Promise((resolve) => {
        if (!Array.isArray(sampleSegments) || sampleSegments.length === 0) {
          resolve([]);
          return;
        }

        const emitted = [];
        sampleSegments.forEach((item, index) => {
          const timer = setTimeout(() => {
            const text = typeof item === 'string' ? item : item?.text || '';
            const seg = pushSegment({
              text,
              confidence: typeof item === 'object' ? item?.confidence ?? null : null,
              t:
                typeof item === 'object' && typeof item?.t === 'number'
                  ? item.t
                  : baseTime + index * intervalMs,
            });
            if (seg) {
              emitted.push(seg);
              streamOpts.onEachSegment?.(seg, index);
            }
            if (index === sampleSegments.length - 1) {
              sampleTimersRef.current = [];
              resolve(emitted);
            }
          }, index * intervalMs);

          sampleTimersRef.current.push(timer);
        });
      });
    },
    [pushSegment, stopSampleStream]
  );

  const transcript = useMemo(
    () => segments.map((s) => s.text).join(' ').trim(),
    [segments]
  );

  const capabilities = useMemo(
    () => ({
      sttSupported,
      ttsSupported,
      ttsVoiceMode: voiceSelection.mode,
      ttsNotice: voiceSelection.notice,
      activeProvider: asrRef.current?.activeProvider || ASR_PROVIDERS.WEB_SPEECH,
      requestedProvider: asrRef.current?.requestedProvider || ASR_PROVIDERS.WEB_SPEECH,
      fallbackUsed: Boolean(asrRef.current?.fallbackUsed),
      bannerMessage: sttSupported ? null : UNSUPPORTED_BANNER_MESSAGE,
    }),
    [sttSupported, ttsSupported, voiceSelection]
  );

  return {
    lang,
    speechLang,
    setLang,
    toggleLang,
    isListening,
    isSpeaking,
    interimTranscript,
    segments,
    transcript,
    error,
    clearError,
    capabilities,
    startListening,
    stopListening,
    speak,
    cancelSpeaking,
    stopSpeaking: cancelSpeaking,
    speakThenListen,
    resetTranscript,
    pushSegment,
    streamSampleSegments,
    stopSampleStream,
  };
}

export default useSpeech;
