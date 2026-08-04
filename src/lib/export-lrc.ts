import type { KaraokeProject } from "./karaoke-types";

function stamp(t: number) {
  const total = Math.max(0, t);
  const m = Math.floor(total / 60);
  const s = Math.floor(total % 60);
  const cs = Math.round((total - Math.floor(total)) * 100);
  const sec = cs === 100 ? s + 1 : s;
  const centis = cs === 100 ? 0 : cs;
  return `[${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}.${String(centis).padStart(2, "0")}]`;
}

export function buildLrc(project: KaraokeProject) {
  const header: string[] = [];
  if (project.songName) header.push(`[ti:${project.songName}]`);
  if (project.artist) header.push(`[ar:${project.artist}]`);
  header.push("[re:ZKARAOKE Maker]");

  const body = project.lines
    .filter((l) => l.time !== null)
    .sort((a, b) => (a.time ?? 0) - (b.time ?? 0))
    .map((l) => `${stamp(l.time as number)}${l.text}`);

  return [...header, ...body].join("\n") + "\n";
}

export function downloadLrc(project: KaraokeProject) {
  const content = buildLrc(project);
  const blob = new Blob([content], { type: "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const base = [project.artist, project.songName].filter(Boolean).join(" - ") || "karaoke";
  a.href = url;
  a.download = `${base.replace(/[\\/:*?"<>|]/g, "_")}.lrc`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface ParsedLrc {
  songName?: string;
  artist?: string;
  lines: { text: string; time: number | null }[];
}

export function parseLrc(content: string): ParsedLrc {
  const out: ParsedLrc = { lines: [] };
  const timeTag = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;

  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;

    const meta = line.match(/^\[(ti|ar|al|re|by):(.*)\]$/i);
    if (meta) {
      const key = meta[1].toLowerCase();
      const value = meta[2].trim();
      if (key === "ti") out.songName = value;
      if (key === "ar") out.artist = value;
      continue;
    }

    timeTag.lastIndex = 0;
    const stamps: number[] = [];
    let m: RegExpExecArray | null;
    let lastEnd = 0;
    while ((m = timeTag.exec(line))) {
      if (m.index !== lastEnd) break; // tags must be at the start
      lastEnd = m.index + m[0].length;
      const frac = m[3] ? Number(`0.${m[3]}`) : 0;
      stamps.push(Number(m[1]) * 60 + Number(m[2]) + frac);
    }

    const text = line.slice(lastEnd).trim();
    if (stamps.length === 0) {
      if (text) out.lines.push({ text, time: null });
      continue;
    }
    if (!text) continue;
    for (const t of stamps) out.lines.push({ text, time: +t.toFixed(2) });
  }

  out.lines.sort((a, b) => (a.time ?? Number.MAX_SAFE_INTEGER) - (b.time ?? Number.MAX_SAFE_INTEGER));
  return out;
}
