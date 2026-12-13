// WebAudio 오실레이터로 짧은 효과음을 합성한다. 외부 음원 없음.
let ctx = null;
let enabled = true;

export function setSoundEnabled(value) {
  enabled = Boolean(value);
}

export function isSoundEnabled() {
  return enabled;
}

function ensureContext() {
  if (!enabled) return null;
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, durationMs, type, gainValue, delayMs) {
  const ac = ensureContext();
  if (!ac) return;
  const start = ac.currentTime + (delayMs || 0) / 1000;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type || 'square';
  osc.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(gainValue || 0.08, start);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + durationMs / 1000);
  osc.connect(gain).connect(ac.destination);
  osc.start(start);
  osc.stop(start + durationMs / 1000 + 0.02);
}

export function playSound(name) {
  if (!enabled) return;
  switch (name) {
    case 'click':
      tone(660, 60, 'square', 0.04);
      break;
    case 'hit':
      tone(160, 120, 'sawtooth', 0.1);
      tone(90, 160, 'triangle', 0.1, 20);
      break;
    case 'gate':
      tone(70, 300, 'sawtooth', 0.14);
      tone(50, 380, 'triangle', 0.12, 40);
      break;
    case 'duel':
      tone(880, 140, 'square', 0.07);
      tone(587, 180, 'square', 0.07, 120);
      break;
    case 'train':
      tone(523, 120, 'sine', 0.09);
      tone(784, 180, 'sine', 0.09, 110);
      break;
    case 'victory':
      tone(523, 160, 'square', 0.08);
      tone(659, 160, 'square', 0.08, 150);
      tone(784, 320, 'square', 0.09, 300);
      break;
    case 'defeat':
      tone(392, 220, 'triangle', 0.09);
      tone(262, 360, 'triangle', 0.09, 200);
      break;
    case 'fanfare':
      tone(523, 180, 'square', 0.09);
      tone(659, 180, 'square', 0.09, 160);
      tone(784, 220, 'square', 0.1, 320);
      tone(1047, 420, 'square', 0.1, 520);
      tone(784, 300, 'triangle', 0.08, 520);
      break;
    case 'sparkle':
      tone(1319, 90, 'sine', 0.07);
      tone(1568, 90, 'sine', 0.07, 80);
      tone(2093, 160, 'sine', 0.08, 160);
      break;
    case 'coin':
      tone(988, 80, 'square', 0.05);
      tone(1319, 140, 'square', 0.05, 70);
      break;
    default:
      tone(440, 80, 'sine', 0.05);
  }
}
