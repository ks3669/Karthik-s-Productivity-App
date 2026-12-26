import { useCallback, useEffect, useRef, useState } from 'react';
import { useOptionalAppTheme } from '../theme/ThemeContext';

interface BrowserSpeechAlternative {
  transcript?: string;
}

interface BrowserSpeechResult {
  isFinal: boolean;
  length: number;
  0?: BrowserSpeechAlternative;
}

interface BrowserSpeechEvent extends Event {
  resultIndex: number;
  results: ArrayLike<BrowserSpeechResult>;
}

interface BrowserSpeechErrorEvent extends Event {
  error?: string;
}

interface BrowserSpeechRecognition extends EventTarget {
  processLocally: boolean;
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((ev: BrowserSpeechErrorEvent) => void) | null;
  onresult: ((ev: BrowserSpeechEvent) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechCtor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): SpeechCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechCtor;
    webkitSpeechRecognition?: SpeechCtor;
  };
  const ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
  return ctor && 'processLocally' in ctor.prototype ? ctor : null;
}

export interface UseSpeechToTextOptions {
  continuous?: boolean;
  lang?: string;
  onInterim?: (text: string) => void;
  onFinal?: (text: string) => void;
}

function mapSpeechErrorMessage(code: string | undefined): string {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission denied. Allow mic access in browser settings and try again.';
    case 'audio-capture':
      return 'No working microphone found on this device.';
    case 'no-speech':
      return 'No speech detected. Tap the mic and speak clearly.';
    case 'language-not-supported':
      return 'Install this language for on-device dictation or choose another language in Settings.';
    case 'network':
      return 'Browser speech service hit a network error. Check your connection.';
    default:
      return 'Could not start voice dictation on this browser.';
  }
}

/**
 * Browser-native Web Speech hook ($0 AI credits).
 * Prompts for microphone permission on user gesture and cleans up mic stream on stop/unmount.
 */
export function useSpeechToText({
  continuous = false,
  lang,
  onInterim,
  onFinal
}: UseSpeechToTextOptions = {}) {
  const appTheme = useOptionalAppTheme();
  const resolvedLang = lang || appTheme?.settings.voiceLang || 'en-US';
  const supported = getSpeechRecognitionCtor() !== null;
  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const onInterimRef = useRef(onInterim);
  const onFinalRef = useRef(onFinal);
  onInterimRef.current = onInterim;
  onFinalRef.current = onFinal;

  const stop = useCallback(() => {
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      try {
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.stop();
      } catch {
        // Ignore already-stopped instances.
      }
    }
    setListening(false);
    setInterimText('');
  }, []);

  useEffect(() => {
    return () => {
      const rec = recognitionRef.current;
      recognitionRef.current = null;
      if (rec) {
        try {
          rec.onresult = null;
          rec.onerror = null;
          rec.onend = null;
          rec.abort();
        } catch {
          // Ignore unmount abort errors.
        }
      }
    };
  }, []);

  const start = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setError('On-device dictation is unavailable here. You can still type or paste text.');
      return;
    }

    stop();
    setError(null);
    setInterimText('');

    const rec = new Ctor();
    rec.continuous = continuous;
    rec.interimResults = true;
    rec.lang = resolvedLang;

    let emittedFinalCount = 0;

    rec.onstart = () => {
      setListening(true);
    };

    rec.onresult = (event) => {
      let interim = '';
      const finalChunks: string[] = [];

      for (let i = Math.max(0, event.resultIndex); i < event.results.length; i += 1) {
        const res = event.results[i];
        const transcript = (res?.[0]?.transcript || '').trim();
        if (!res || !transcript) continue;

        if (res.isFinal) {
          if (i >= emittedFinalCount) {
            emittedFinalCount = i + 1;
            finalChunks.push(transcript);
          }
        } else {
          interim += (interim ? ' ' : '') + transcript;
        }
      }

      if (finalChunks.length > 0) {
        const combined = finalChunks.join(' ').trim();
        setInterimText('');
        onFinalRef.current?.(combined);
      } else {
        setInterimText(interim);
        if (interim) {
          onInterimRef.current?.(interim);
        }
      }
    };

    rec.onerror = (event) => {
      if (event.error === 'aborted') return;
      setError(mapSpeechErrorMessage(event.error));
      setListening(false);
      setInterimText('');
      recognitionRef.current = null;
    };

    rec.onend = () => {
      if (recognitionRef.current === rec) {
        recognitionRef.current = null;
      }
      setListening(false);
      setInterimText('');
    };

    recognitionRef.current = rec;
    try {
      rec.processLocally = true;
      if (!rec.processLocally) {
        recognitionRef.current = null;
        setError('On-device dictation is unavailable in this browser.');
        return;
      }
      rec.start();
    } catch {
      recognitionRef.current = null;
      setListening(false);
      setError('Unable to access microphone. Close other recordings and retry.');
    }
  }, [continuous, resolvedLang, stop]);

  const toggle = useCallback(() => {
    if (listening) {
      stop();
    } else {
      start();
    }
  }, [listening, start, stop]);

  const clearError = useCallback(() => setError(null), []);

  return {
    supported,
    listening,
    interimText,
    error,
    start,
    stop,
    toggle,
    clearError
  };
}
