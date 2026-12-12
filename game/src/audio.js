// Tiny WebAudio synth — footsteps, shard chimes and the gate fanfare.
// No audio files: every sound is a few oscillators shaped on the fly.

let ctx = null;
let muted = false;

export function setMuted(value) { muted = value; }
export function isMuted() { return muted; }

function ensureContext() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, dur, type, gain, when = 0, slideTo = null) {
  const ac = ensureContext();
  if (!ac || muted) return;
  const t0 = ac.currentTime + when;
  const osc = ac.createOscillator();
  const amp = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  amp.gain.setValueAtTime(gain, t0);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(amp).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

export function playStep() { tone(180 + Math.random() * 60, 0.07, 'triangle', 0.03); }
export function playBump() { tone(90, 0.1, 'sine', 0.06, 0, 60); }
export function playShard(n) {
  const base = 660 * Math.pow(1.122, n);
  tone(base, 0.35, 'sine', 0.12);
  tone(base * 1.5, 0.45, 'sine', 0.08, 0.07);
  tone(base * 2, 0.5, 'triangle', 0.05, 0.14);
}
export function playGateOpen() {
  [392, 523, 659, 784].forEach((f, i) => tone(f, 0.6, 'triangle', 0.1, i * 0.11));
}
export function playWin() {
  [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, 0.55, 'triangle', 0.11, i * 0.13));
}
export function playClick() { tone(880, 0.08, 'sine', 0.05); }
