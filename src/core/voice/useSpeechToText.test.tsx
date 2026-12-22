// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { useSpeechToText } from './useSpeechToText';

afterEach(() => { vi.unstubAllGlobals(); });

it.each(['missing', 'remote-only', 'local', 'ignored'])(
  'starts only when local processing is supported and active (%s)',
  async mode => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const start = vi.fn();
    class Recognition {
      start = start;
      abort() {}
      stop() {}
    }
    if (mode === 'local' || mode === 'ignored') {
      Object.defineProperty(Recognition.prototype, 'processLocally', {
        get() { return this.local === true; },
        set(value) { if (mode === 'local') this.local = value; }
      });
    }
    vi.stubGlobal('SpeechRecognition', mode === 'missing' ? undefined : Recognition);
    let voice!: ReturnType<typeof useSpeechToText>;
    function Probe() {
      voice = useSpeechToText();
      return null;
    }
    const root = createRoot(document.createElement('div'));
    try {
      await act(async () => root.render(<Probe />));
      act(() => voice.start());
      expect(start).toHaveBeenCalledTimes(mode === 'local' ? 1 : 0);
      if (mode !== 'local') expect(voice.error).toContain('On-device');
    } finally {
      act(() => root.unmount());
    }
  }
);
