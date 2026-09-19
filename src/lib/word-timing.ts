import type { SyncedLine, WordTiming } from "./karaoke-types";

export const splitWords = (text: string): string[] =>
  text.trim().split(/\s+/).filter(Boolean);

export const makeWords = (text: string): WordTiming[] =>
  splitWords(text).map((t) => ({ text: t, time: null }));

/** Words for a line, creating empty placeholders when none are stored yet. */
export function ensureWords(line: SyncedLine): WordTiming[] {
  if (line.words && line.words.length) return line.words;
  return makeWords(line.text);
}

export function withWords(lines: SyncedLine[]): SyncedLine[] {
  return lines.map((l) => (l.words && l.words.length ? l : { ...l, words: makeWords(l.text) }));
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Resolve a start time for every word in a line. Words that were marked keep
 * their own time; the rest are spread between the surrounding known times,
 * weighted by how long each word takes to sing.
 */
export function resolveWordTimes(
  line: SyncedLine,
  lineEnd: number,
): { words: WordTiming[]; times: number[] } {
  const words = ensureWords(line);
  const start = line.time ?? 0;
  const weights = words.map((w) => Math.max(1, w.text.replace(/[^a-z]/gi, "").length || 1));
  const times: number[] = new Array(words.length).fill(NaN);
  words.forEach((w, i) => {
    if (typeof w.time === "number") times[i] = w.time;
  });
  if (Number.isNaN(times[0])) times[0] = start;

  let i = 0;
  while (i < words.length) {
    if (!Number.isNaN(times[i])) {
      i++;
      continue;
    }
    let prev = i - 1;
    while (prev >= 0 && Number.isNaN(times[prev])) prev--;
    let next = i;
    while (next < words.length && Number.isNaN(times[next])) next++;
    const prevT = prev >= 0 ? times[prev] : start;
    const nextT = next < words.length ? times[next] : Math.max(lineEnd, prevT + 0.5);
    const span = Math.max(0.05, nextT - prevT);
    const slice = weights.slice(prev + 1, next < words.length ? next : words.length);
    const total = slice.reduce((s, w) => s + w, 0) || 1;
    let acc = 0;
    for (let k = prev + 1; k < (next < words.length ? next : words.length); k++) {
      acc += weights[k - 1] ?? weights[k];
      times[k] = prevT + (span * acc) / total;
    }
    i = next < words.length ? next + 1 : words.length;
  }

  // keep chronological
  for (let k = 1; k < times.length; k++) {
    if (times[k] < times[k - 1]) times[k] = times[k - 1];
  }
  return { words, times };
}

/**
 * Fraction of the line (0..1) that should be highlighted right now.
 * In word mode the sweep follows each word's own timing; otherwise it glides
 * evenly from the line's time to the next line's time.
 */
export function lineProgress(
  line: SyncedLine,
  currentTime: number,
  lineEnd: number,
  wordMode: boolean,
): number {
  if (line.time === null) return 0;
  const span = Math.max(0.1, lineEnd - line.time);
  if (!wordMode) return clamp01((currentTime - line.time) / span);

  const { words, times } = resolveWordTimes(line, lineEnd);
  if (!words.length) return clamp01((currentTime - line.time) / span);

  const chars = words.map((w) => w.text.length);
  const totalChars = chars.reduce((s, c) => s + c, 0) + Math.max(0, words.length - 1);
  if (totalChars <= 0) return 0;
  if (currentTime < times[0]) return 0;

  let idx = 0;
  for (let i = 0; i < times.length; i++) if (times[i] <= currentTime) idx = i;
  const wordStart = times[idx];
  const wordEnd = idx + 1 < times.length ? times[idx + 1] : Math.max(lineEnd, wordStart + 0.3);
  const frac = clamp01((currentTime - wordStart) / Math.max(0.05, wordEnd - wordStart));

  let before = 0;
  for (let i = 0; i < idx; i++) before += chars[i] + 1;
  const highlighted = before + chars[idx] * frac + (idx > 0 ? 0 : 0);
  return clamp01(highlighted / totalChars);
}
