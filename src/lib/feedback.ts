// Sonido y vibración de feedback (baratos: un oscilador de WebAudio y navigator.vibrate). Respetan las preferencias del usuario.
import { getPrefs } from '@/lib/prefs';

let ctx: AudioContext | null = null;
function tone(freqs: number[], step = 0.09, type: OscillatorType = 'sine', gain = 0.06) {
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    ctx ??= new Ctor();
    if (ctx.state === 'suspended') void ctx.resume();
    const now = ctx.currentTime;
    freqs.forEach((f, i) => {
      const osc = ctx!.createOscillator(); const g = ctx!.createGain();
      osc.type = type; osc.frequency.value = f;
      g.gain.setValueAtTime(0.0001, now + i * step); g.gain.exponentialRampToValueAtTime(gain, now + i * step + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, now + i * step + step * 1.6);
      osc.connect(g).connect(ctx!.destination); osc.start(now + i * step); osc.stop(now + i * step + step * 1.7);
    });
  } catch { /* sin audio */ }
}
const buzz = (pattern: number | number[]) => { try { navigator.vibrate?.(pattern); } catch { /* no soportado (iOS) */ } };

export const feedback = {
  tap() { if (getPrefs().haptics) buzz(8); },
  success() { const p = getPrefs(); if (p.haptics) buzz([18, 40, 28]); if (p.sound) tone([659, 880, 1175]); },
  error() { const p = getPrefs(); if (p.haptics) buzz([60, 50, 60]); if (p.sound) tone([220, 165], 0.12, 'triangle'); },
  notify() { const p = getPrefs(); if (p.haptics) buzz(25); if (p.sound) tone([988, 1319], 0.08); },
};
