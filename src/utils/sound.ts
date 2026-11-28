import { SoundTone } from '../types';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => undefined);
  }
  return sharedAudioCtx;
}

export function playNotificationSound(tone: SoundTone): void {
  if (tone === 'none') return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const notes: Array<{ freq: number; start: number; duration: number; gain: number; type: OscillatorType }> =
      tone === 'bell'
        ? [
            { freq: 880, start: 0, duration: 0.45, gain: 0.16, type: 'sine' },
            { freq: 1318.5, start: 0.08, duration: 0.4, gain: 0.12, type: 'sine' },
          ]
        : tone === 'soft'
        ? [
            { freq: 523.25, start: 0, duration: 0.35, gain: 0.1, type: 'triangle' },
            { freq: 659.25, start: 0.14, duration: 0.4, gain: 0.09, type: 'triangle' },
          ]
        : [
            { freq: 587.33, start: 0, duration: 0.2, gain: 0.14, type: 'sine' },
            { freq: 880, start: 0.13, duration: 0.32, gain: 0.14, type: 'sine' },
          ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = note.type;
      osc.frequency.setValueAtTime(note.freq, now + note.start);

      gain.gain.setValueAtTime(0.0001, now + note.start);
      gain.gain.exponentialRampToValueAtTime(note.gain, now + note.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + note.start);
      osc.stop(now + note.start + note.duration + 0.02);
    }
  } catch {
    // Browser autoplay policies may restrict audio until user interaction
  }
}
