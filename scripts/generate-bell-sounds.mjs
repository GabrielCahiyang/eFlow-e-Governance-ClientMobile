import fs from "node:fs";
import path from "node:path";

/**
 * Generates 16-bit PCM WAV files reproducing eFlow Web's exact synthesized bell
 * chimes (`EflowWeb/src/app/features/notifications/notificationSound.ts`):
 * - Normal: single warm resonant bell strike at A5 (880 Hz, 0.42s decay)
 * - Urgent: crisp two-note bell chime A5 (880 Hz, 0.34s) -> C#6 (1108.73 Hz, +145ms, 0.44s)
 * Both use the same warm partials: fundamental (1.0), octave (0.32), fifth-above-octave (0.12).
 */
const SAMPLE_RATE = 44100;
const ATTACK_SEC = 0.012;
const PARTIALS = [
  [1.0, 1.0],
  [2.0, 0.32],
  [2.997, 0.12],
];

function renderBellStrike(buffer, startSec, fundamentalHz, peakGain, decaySec) {
  const startSample = Math.floor(startSec * SAMPLE_RATE);
  const totalSamples = Math.ceil((decaySec + 0.04) * SAMPLE_RATE);
  const attackSamples = Math.max(1, Math.floor(ATTACK_SEC * SAMPLE_RATE));
  const minEnv = 0.0001;
  const peakEnv = Math.max(0.0002, peakGain);
  const decaySamples = Math.max(1, Math.floor((decaySec - ATTACK_SEC) * SAMPLE_RATE));

  for (let i = 0; i < totalSamples; i++) {
    const idx = startSample + i;
    if (idx < 0 || idx >= buffer.length) continue;
    const t = i / SAMPLE_RATE;
    let env;
    if (i < attackSamples) {
      env = minEnv * Math.pow(peakEnv / minEnv, i / attackSamples);
    } else if (t <= decaySec) {
      const progress = (i - attackSamples) / decaySamples;
      env = peakEnv * Math.pow(minEnv / peakEnv, Math.min(1, progress));
    } else {
      // Gentle cosine tail fade over final 30ms to avoid clicks
      const tail = (t - decaySec) / 0.04;
      env = minEnv * Math.max(0, 1 - tail);
    }

    let sample = 0;
    for (const [ratio, weight] of PARTIALS) {
      sample += Math.sin(2 * Math.PI * fundamentalHz * ratio * t) * weight;
    }
    buffer[idx] += sample * env;
  }
}

function encodeWav(floatSamples) {
  let maxAbs = 0;
  for (let i = 0; i < floatSamples.length; i++) {
    const abs = Math.abs(floatSamples[i]);
    if (abs > maxAbs) maxAbs = abs;
  }
  // Normalize cleanly to -2 dBFS (~0.78 peak) so mobile speakers sound crisp without clipping.
  const scale = maxAbs > 0 ? 0.78 / maxAbs : 1;
  const numSamples = floatSamples.length;
  const dataBytes = numSamples * 2;
  const out = Buffer.alloc(44 + dataBytes);

  out.write("RIFF", 0);
  out.writeUInt32LE(36 + dataBytes, 4);
  out.write("WAVE", 8);
  out.write("fmt ", 12);
  out.writeUInt32LE(16, 16); // PCM chunk size
  out.writeUInt16LE(1, 20); // PCM format
  out.writeUInt16LE(1, 22); // Mono
  out.writeUInt32LE(SAMPLE_RATE, 24);
  out.writeUInt32LE(SAMPLE_RATE * 2, 28); // Byte rate
  out.writeUInt16LE(2, 32); // Block align
  out.writeUInt16LE(16, 34); // Bits per sample
  out.write("data", 36);
  out.writeUInt32LE(dataBytes, 40);

  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, floatSamples[i] * scale));
    out.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  return out;
}

const outDir = path.resolve(import.meta.dirname, "../assets/sounds");
fs.mkdirSync(outDir, { recursive: true });

// Normal bell chime: A5 (880 Hz), 0.42s decay
const normal = new Float32Array(Math.ceil(0.52 * SAMPLE_RATE));
renderBellStrike(normal, 0.005, 880, 0.16, 0.42);
fs.writeFileSync(path.join(outDir, "eflow-bell-normal.wav"), encodeWav(normal));

// Urgent bell chime: A5 (880 Hz) -> C#6 (1108.73 Hz, +145ms)
const urgent = new Float32Array(Math.ceil(0.66 * SAMPLE_RATE));
renderBellStrike(urgent, 0.005, 880, 0.16, 0.34);
renderBellStrike(urgent, 0.15, 1108.73, 0.16 * 1.05, 0.44);
fs.writeFileSync(path.join(outDir, "eflow-bell-urgent.wav"), encodeWav(urgent));

console.log("Generated eflow-bell-normal.wav and eflow-bell-urgent.wav in", outDir);
