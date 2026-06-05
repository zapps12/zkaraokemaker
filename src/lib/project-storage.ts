import type { KaraokeProject } from "./karaoke-types";

const KEY = "zkaraoke:load-project";

// Strip blob: URLs which are session-only and won't survive a reload.
export function sanitizeForSave(p: KaraokeProject): KaraokeProject {
  const strip = (u: string | null | undefined) =>
    u && u.startsWith("blob:") ? null : (u ?? null);
  return {
    ...p,
    audioUrl: strip(p.audioUrl),
    stems: {
      vocals: p.stems.vocals ? { ...p.stems.vocals, url: strip(p.stems.vocals.url) ?? "" } : null,
      backing: p.stems.backing ? { ...p.stems.backing, url: strip(p.stems.backing.url) ?? "" } : null,
      instruments: p.stems.instruments ? { ...p.stems.instruments, url: strip(p.stems.instruments.url) ?? "" } : null,
    },
    background: {
      ...p.background,
      url: p.background.type === "color" ? null : strip(p.background.url),
    },
  };
}

export function stashLoad(project: KaraokeProject) {
  try { sessionStorage.setItem(KEY, JSON.stringify(project)); } catch {}
}
export function popLoad(): KaraokeProject | null {
  try {
    const s = sessionStorage.getItem(KEY);
    if (!s) return null;
    sessionStorage.removeItem(KEY);
    return JSON.parse(s);
  } catch { return null; }
}
