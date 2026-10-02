import type { SyncedLine } from "./karaoke-types";
import { ensureWords } from "./word-timing";

/**
 * Local, offline word timing. Finds the moments where a new sung syllable
 * starts (energy onsets) and snaps every line/word to the nearest one, so the
 * highlight stays locked to the real song without any AI calls.
 */
const HOP = 0.01; // 10ms frames

export function detectOnsets(data: Float32Array, sampleRate: number) {
  const hop = Math.max(1, Math.round(sampleRate * HOP));
  const frames = Math.floor(data.length / hop);
  const env = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let s = 0;
    const o = f * hop;
    for (let i = 0; i < hop; i++) {
      const v = data[o + i] || 0;
      s += v * v;
    }
    env[f] = Math.log(1e-6 + Math.sqrt(s / hop));
  }
  // positive energy rise over ~50ms
  const flux = new Float32Array(frames);
  for (let f = 5; f < frames; f++) flux[f] = Math.max(0, env[f] - env[f - 5]);
  const sorted = Array.from(flux).filter((v) => v > 0).sort((a, b) => a - b);
  const thr = sorted[Math.floor(sorted.length * 0.6)] ?? 0.1;
  const max = sorted[sorted.length - 1] || 1;
  const onsets: { time: number; strength: number }[] = [];
  let last = -1;
  for (let f = 6; f < frames - 1; f++) {
    if (flux[f] > thr && flux[f] >= flux[f - 1] && flux[f] >= flux[f + 1] && f - last > 8) {
      // report the start of the rise
      onsets.push({ time: Math.max(0, (f - 4) * HOP), strength: flux[f] / max });
      last = f;
    }
  }
  return onsets;
}

function nearest(
  onsets: { time: number; strength: number }[],
  target: number,
  lo: number,
  hi: number,
  radius: number,
) {
  let best: number | null = null;
  let bestScore = Infinity;
  // binary search start
  let a = 0;
  let b = onsets.length;
  while (a < b) {
    const m = (a + b) >> 1;
    if (onsets[m].time < target - radius) a = m + 1;
    else b = m;
  }
  for (let i = a; i < onsets.length && onsets[i].time <= target + radius; i++) {
    const t = onsets[i].time;
    if (t < lo || t > hi) continue;
    const score = Math.abs(t - target) / radius - onsets[i].strength * 0.6;
    if (score < bestScore) {
      bestScore = score;
      best = t;
    }
  }
  return best;
}

const syl = (w: string) => Math.max(1, (w.toLowerCase().match(/[aeiouy]+/g) || []).length);

/** Snap line starts and fill in word times aligned to detected onsets. */
export function snapLinesToAudio(
  lines: SyncedLine[],
  data: Float32Array,
  sampleRate: number,
  duration: number,
): SyncedLine[] {
  const onsets = detectOnsets(data, sampleRate);
  if (!onsets.length) return lines;
  const out = lines.map((l) => ({ ...l }));

  // 1) nudge line starts (±0.4s) to a real onset, keeping order
  let prev = -Infinity;
  for (let i = 0; i < out.length; i++) {
    const t = out[i].time;
    if (t === null) continue;
    const snapped = nearest(onsets, t, prev + 0.2, duration, 0.4);
    const v = snapped ?? t;
    out[i].time = +Math.max(prev + 0.2, v).toFixed(2);
    prev = out[i].time as number;
  }

  // 2) per-word times between this line and the next
  for (let i = 0; i < out.length; i++) {
    const start = out[i].time;
    if (start === null) continue;
    let end = duration;
    for (let j = i + 1; j < out.length; j++) {
      if (out[j].time !== null) {
        end = out[j].time as number;
        break;
      }
    }
    const words = ensureWords(out[i]);
    if (!words.length) continue;
    // cap the sung span so long gaps (breaks) don't stretch the last words
    const weights = words.map((w) => syl(w.text));
    const total = weights.reduce((s, w) => s + w, 0);
    const span = Math.min(end - start, Math.max(1, total * 0.45));
    const times: number[] = [start];
    let acc = 0;
    let lastT = start;
    for (let k = 1; k < words.length; k++) {
      acc += weights[k - 1];
      const expected = start + (span * acc) / total;
      const radius = Math.max(0.12, Math.min(0.35, (span / words.length) * 0.6));
      const snapped = nearest(onsets, expected, lastT + 0.08, end - 0.05, radius);
      const t = Math.min(end - 0.05, Math.max(lastT + 0.08, snapped ?? expected));
      times.push(+t.toFixed(2));
      lastT = t;
    }
    out[i].words = words.map((w, k) => ({ ...w, time: times[k] }));
  }
  return out;
}
