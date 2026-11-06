import type { SyncedLine } from "./karaoke-types";

/** Apply heard lyric timestamps without sound-peak snapping or invented matches. */
export function applyConfirmedLyricTiming(
  lines: SyncedLine[],
  times: Array<number | null>,
  wordTimes: Array<Array<number | null> | undefined>,
  duration: number,
): SyncedLine[] {
  return lines.map((line, i) => {
    const time = times[i] ?? null;
    if (time === null) return line;
    const nextStart = times.slice(i + 1).find((t) => t !== null) ?? duration;
    let previous = time;
    const words = line.text.trim().split(/\s+/).filter(Boolean).map((text, wi) => {
      if (wi === 0) return { text, time };
      const raw = wordTimes[i]?.[wi];
      if (raw == null || !Number.isFinite(raw) || raw <= previous || raw >= nextStart) {
        return { text, time: null };
      }
      previous = raw;
      return { text, time: raw };
    });
    return { ...line, time, words };
  });
}