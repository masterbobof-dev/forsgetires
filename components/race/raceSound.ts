import { soundOn } from '../game/sound';

/**
 * Sounds of the race, made on the fly (no files): the motor that sings higher the faster the kart goes,
 * a star, the arrows, a jump, the countdown, the finish. Starts on the first touch (phones need that).
 */
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let motor: { o: OscillatorNode; o2: OscillatorNode; g: GainNode; f: BiquadFilterNode } | null = null;
let noise: AudioBuffer | null = null;

export const unlockRaceSound = () => {
  try {
    if (!ctx) {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') ctx.resume();
  } catch { /* no sound here */ }
};

const ok = () => !!ctx && !!master && ctx.state === 'running' && soundOn();

const tone = (from: number, to: number, peak: number, len: number, type: OscillatorType = 'sine', delay = 0) => {
  if (!ok()) return;
  const t = ctx!.currentTime + delay;
  const o = ctx!.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + len);
  const g = ctx!.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(master!); o.start(t); o.stop(t + len + 0.05);
};
const whoosh = (freq: number, peak: number, len: number) => {
  if (!ok() || !noise) return;
  const t = ctx!.currentTime;
  const s = ctx!.createBufferSource(); s.buffer = noise;
  const f = ctx!.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.8;
  f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(freq * 3, t + len);
  const g = ctx!.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  s.connect(f).connect(g).connect(master!); s.start(t, Math.random() * 0.5); s.stop(t + len + 0.05);
};

export const sfx = {
  star: () => { tone(988, 988, 0.12, 0.12, 'triangle'); tone(1319, 1319, 0.12, 0.25, 'triangle', 0.08); },
  boost: () => { whoosh(400, 0.35, 0.6); tone(220, 660, 0.06, 0.5, 'sawtooth'); },
  jump: () => tone(260, 620, 0.12, 0.35, 'square'),
  land: () => { whoosh(150, 0.25, 0.18); tone(110, 60, 0.2, 0.15); },
  bump: () => tone(140, 90, 0.08, 0.08, 'square'),
  beep: (high = false) => tone(high ? 880 : 440, high ? 880 : 440, 0.18, high ? 0.6 : 0.25, 'square'),
  lap: () => [659, 784].forEach((f, k) => tone(f, f, 0.12, 0.18, 'triangle', k * 0.1)),
  win: () => [523, 659, 784, 1047, 784, 1047].forEach((f, k) => tone(f, f, 0.14, k === 5 ? 0.7 : 0.18, 'triangle', k * 0.14)),
  finish: () => [523, 659, 784].forEach((f, k) => tone(f, f, 0.13, 0.3, 'triangle', k * 0.12)),
};

/** the motor: on while racing; `speed` 0…1.5 */
export const motorSound = (on: boolean, speed = 0) => {
  if (!ok()) { if (motor) { motor.g.gain.value = 0; } return; }
  if (!motor && on) {
    const o = ctx!.createOscillator(), o2 = ctx!.createOscillator(), g = ctx!.createGain(), f = ctx!.createBiquadFilter();
    o.type = 'sawtooth'; o2.type = 'square'; f.type = 'lowpass'; f.frequency.value = 600; g.gain.value = 0;
    o.connect(f); o2.connect(f); f.connect(g).connect(master!);
    o.start(); o2.start();
    motor = { o, o2, g, f };
  }
  if (!motor) return;
  const t = ctx!.currentTime;
  const base = 55 + speed * 95;
  motor.o.frequency.setTargetAtTime(base, t, 0.08);
  motor.o2.frequency.setTargetAtTime(base * 0.5, t, 0.08);
  motor.f.frequency.setTargetAtTime(400 + speed * 900, t, 0.1);
  motor.g.gain.setTargetAtTime(on ? 0.05 + speed * 0.03 : 0, t, 0.1);
};

export const stopRaceSound = () => {
  if (motor) { try { motor.o.stop(); motor.o2.stop(); } catch { /* stopped */ } motor = null; }
};
