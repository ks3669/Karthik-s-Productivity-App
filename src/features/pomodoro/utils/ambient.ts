export type AmbientSoundMode = 'off' | 'rain' | 'brown';

let audioCtx: AudioContext | null = null;
let sourceNode: AudioBufferSourceNode | null = null;
let gainNode: GainNode | null = null;
let stopTimerId: number | null = null;
let currentMode: AmbientSoundMode = 'off';

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  return audioCtx;
}

function createNoiseBuffer(ctx: AudioContext, kind: 'rain' | 'brown'): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = sampleRate * 4;
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const output = buffer.getChannelData(0);

  if (kind === 'brown') {
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      output[i] = (lastOut + 0.02 * white) / 1.02;
      lastOut = output[i];
      output[i] *= 2.8;
    }
  } else {
    // Pink-ish rain noise buffer
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      output[i] = (b0 + b1 + b2 + white * 0.1848) * 0.12;
    }
  }
  return buffer;
}

/** What plays now. The sound goes on while the page around it starts afresh. */
export const getAmbientSound = (): AmbientSoundMode => currentMode;

export function stopAmbientSound(): void {
  currentMode = 'off';
  if (stopTimerId !== null) {
    window.clearTimeout(stopTimerId);
    stopTimerId = null;
  }
  if (gainNode && audioCtx) {
    try {
      const now = audioCtx.currentTime;
      gainNode.gain.cancelScheduledValues(now);
      gainNode.gain.setTargetAtTime(0.0001, now, 0.08);
    } catch {
      // Ignore.
    }
  }
  const srcToStop = sourceNode;
  sourceNode = null;
  if (srcToStop) {
    stopTimerId = window.setTimeout(() => {
      stopTimerId = null;
      try {
        srcToStop.stop();
        srcToStop.disconnect();
      } catch {
        // Ignore.
      }
      // Suspend the audio thread when idle so the OS stops burning battery in silence.
      if (currentMode === 'off' && audioCtx && audioCtx.state === 'running') {
        void audioCtx.suspend().catch(() => {});
      }
    }, 180);
  } else if (audioCtx && audioCtx.state === 'running') {
    void audioCtx.suspend().catch(() => {});
  }
}

export function setAmbientSound(mode: AmbientSoundMode): void {
  if (mode === currentMode) return;
  stopAmbientSound();
  if (mode === 'off') return;

  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume();
  }

  try {
    const buffer = createNoiseBuffer(ctx, mode);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    if (mode === 'brown') {
      filter.type = 'lowpass';
      filter.frequency.value = 340;
    } else {
      filter.type = 'bandpass';
      filter.frequency.value = 1100;
      filter.Q.value = 0.45;
    }

    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(mode === 'brown' ? 0.18 : 0.12, now + 0.35);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);

    sourceNode = src;
    gainNode = gain;
    currentMode = mode;
  } catch {
    currentMode = 'off';
  }
}
