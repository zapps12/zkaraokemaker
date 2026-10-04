import type { KaraokeProject, StemFile } from "./karaoke-types";

export type StemKey = "vocals" | "backing" | "instruments";

export type AudioSource =
  | { kind: "audio"; url: string; label: string }
  | { kind: "youtube"; videoId: string; url: string; label: string }
  | { kind: "stem"; key: StemKey; stem: StemFile; url: string; label: string };

const STEM_ORDER: StemKey[] = ["vocals", "backing", "instruments"];

export function getPrimaryAudioSource(project: KaraokeProject): AudioSource | null {
  if (project.audioUrl) return { kind: "audio", url: project.audioUrl, label: "audio" };
  if (project.youtubeId)
    return {
      kind: "youtube",
      videoId: project.youtubeId,
      url: `youtube:${project.youtubeId}`,
      label: "YouTube",
    };

  for (const key of STEM_ORDER) {
    const stem = project.stems[key];
    if (stem?.url) return { kind: "stem", key, stem, url: stem.url, label: stem.name || key };
  }

  return null;
}

/** Audio the app can actually decode (YouTube can't be analysed). */
export function getSyncAudioSource(project: KaraokeProject): AudioSource | null {
  const vocals = project.stems.vocals;
  if (vocals?.url) {
    return { kind: "stem", key: "vocals", stem: vocals, url: vocals.url, label: "vocals" };
  }
  const p = getPrimaryAudioSource(project);
  return p?.kind === "youtube" ? null : p;
}

export function hasPlayableAudio(project: KaraokeProject) {
  return Boolean(getPrimaryAudioSource(project));
}
