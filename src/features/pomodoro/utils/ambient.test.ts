// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setAmbientSound, stopAmbientSound } from './ambient';

describe('Pomodoro ambient AudioContext lifecycle', () => {
  afterEach(() => {
    stopAmbientSound();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('suspends the AudioContext after fade-out when sound turns off', () => {
    vi.useFakeTimers();
    const suspend = vi.fn().mockResolvedValue(undefined);
    const resume = vi.fn().mockResolvedValue(undefined);
    const stop = vi.fn();
    const disconnect = vi.fn();

    class FakeAudioContext {
      sampleRate = 8000;
      currentTime = 0;
      state: AudioContextState = 'running';
      destination = {};
      createBuffer(_ch: number, len: number) {
        return { getChannelData: () => new Float32Array(len) };
      }
      createBufferSource() {
        return { buffer: null, loop: false, connect: () => {}, start: () => {}, stop, disconnect };
      }
      createBiquadFilter() {
        return { type: 'lowpass', frequency: { value: 0 }, Q: { value: 0 }, connect: () => {} };
      }
      createGain() {
        return {
          gain: {
            setValueAtTime: () => {},
            cancelScheduledValues: () => {},
            setTargetAtTime: () => {},
            linearRampToValueAtTime: () => {}
          },
          connect: () => {}
        };
      }
      suspend() {
        this.state = 'suspended';
        return suspend();
      }
      resume() {
        this.state = 'running';
        return resume();
      }
    }

    vi.stubGlobal('AudioContext', FakeAudioContext);

    setAmbientSound('brown');
    expect(suspend).not.toHaveBeenCalled();

    stopAmbientSound();
    expect(suspend).not.toHaveBeenCalled(); // waits for 180ms fade-out

    vi.advanceTimersByTime(200);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(suspend).toHaveBeenCalledTimes(1);

    // Turning sound back on resumes cleanly
    setAmbientSound('rain');
    expect(resume).toHaveBeenCalledTimes(1);
  });
});
