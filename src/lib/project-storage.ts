import type { KaraokeProject } from "./karaoke-types";
import { getSignedUrl } from "./media-upload";

const KEY = "zkaraoke:load-project";

// Strip blob: URLs (session-only). Cloud signed URLs and paths are preserved.
export function sanitizeForSave(p: KaraokeProject): KaraokeProject {
  const strip = (u: string | null | undefined) =>
    u && u.startsWith("blob:") ? null : (u ?? null);
  return {
    ...p,
    audioUrl: strip(p.audioUrl),
    audioPath: p.audioPath ?? null,
    stems: {
      vocals: p.stems.vocals
        ? { ...p.stems.vocals, url: strip(p.stems.vocals.url) ?? "", path: p.stems.vocals.path ?? null }
        : null,
      backing: p.stems.backing
        ? { ...p.stems.backing, url: strip(p.stems.backing.url) ?? "", path: p.stems.backing.path ?? null }
        : null,
      instruments: p.stems.instruments
        ? { ...p.stems.instruments, url: strip(p.stems.instruments.url) ?? "", path: p.stems.instruments.path ?? null }
        : null,
    },
    background: {
      ...p.background,
      url: p.background.type === "color" ? null : strip(p.background.url),
      path: p.background.path ?? null,
    },
  };
}

// Re-mint signed URLs from stored paths so projects load without re-uploading.
export async function rehydrateProject(p: KaraokeProject): Promise<KaraokeProject> {
  const refresh = async (path?: string | null) => (path ? await getSignedUrl(path).catch(() => null) : null);

  const [audioUrl, vocalsUrl, backingUrl, instrumentsUrl, bgUrl] = await Promise.all([
    refresh(p.audioPath),
    refresh(p.stems.vocals?.path),
    refresh(p.stems.backing?.path),
    refresh(p.stems.instruments?.path),
    refresh(p.background.path),
  ]);

  return {
    ...p,
    audioUrl: audioUrl ?? p.audioUrl,
    stems: {
      vocals: p.stems.vocals ? { ...p.stems.vocals, url: vocalsUrl ?? p.stems.vocals.url } : null,
      backing: p.stems.backing ? { ...p.stems.backing, url: backingUrl ?? p.stems.backing.url } : null,
      instruments: p.stems.instruments ? { ...p.stems.instruments, url: instrumentsUrl ?? p.stems.instruments.url } : null,
    },
    background: { ...p.background, url: bgUrl ?? p.background.url },
  };
}

export function stashLoad(project: KaraokeProject) {
  try { sessionStorage.setItem(KEY, JSON.stringify(project)); } catch { /* ignore */ }
}
export function popLoad(): KaraokeProject | null {
  try {
    const s = sessionStorage.getItem(KEY);
    if (!s) return null;
    sessionStorage.removeItem(KEY);
    return JSON.parse(s);
  } catch { return null; }
}
