import type { KaraokeProject, StemFile } from "./karaoke-types";

export type StemKey = "vocals" | "backing" | "instruments";

export type AudioSource =
  | { kind: "audio"; url: string; label: string }
  | { kind: "stem"; key: StemKey; stem: StemFile; url: string; label: string };

const STEM_ORDER: StemKey[] = ["vocals", "backing", "instruments"];

export function getPrimaryAudioSource(project: KaraokeProject): AudioSource | null {
  if (project.audioUrl) return { kind: "audio", url: project.audioUrl, label: "audio" };

  for (const key of STEM_ORDER) {
    const stem = project.stems[key];
    if (stem?.url) return { kind: "stem", key, stem, url: stem.url, label: stem.name || key };
  }

  return null;
}

/** Audio the app can actually decode and analyse. */
export function getSyncAudioSource(project: KaraokeProject): AudioSource | null {
  const vocals = project.stems.vocals;
  if (vocals?.url) {
    return { kind: "stem", key: "vocals", stem: vocals, url: vocals.url, label: "vocals" };
  }
  return getPrimaryAudioSource(project);
}

export function hasPlayableAudio(project: KaraokeProject) {
  return Boolean(getPrimaryAudioSource(project));
}
