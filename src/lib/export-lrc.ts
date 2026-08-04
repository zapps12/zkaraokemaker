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
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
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
