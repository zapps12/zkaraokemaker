export interface WordTiming {
  text: string;
  time: number | null; // seconds
}

export interface SyncedLine {
  text: string;
  time: number | null; // seconds
  words?: WordTiming[];
}

export interface InstrumentalBreak {
  id: string;
  start: number;
  end: number | null;
}

export interface StemFile {
  name: string;
  url: string;
  path?: string | null; // storage path for cloud-saved stems
  enabled: boolean;
  volume: number; // 0..1
}

export interface KaraokeProject {
  songName: string;
  artist: string;
  lines: SyncedLine[];
  instrumentalBreaks?: InstrumentalBreak[];
  audioUrl: string | null;
  audioPath?: string | null;
  youtubeId?: string | null;
  stems: {
    vocals: StemFile | null;
    backing: StemFile | null;
    instruments: StemFile | null;
  };
  background: {
    type: "color" | "image" | "video";
    url: string | null;
    path?: string | null;
    name?: string | null;
    color: string;
  };
  style: {
    fontFamily: string;
    activeColor: string;
    inactiveColor: string;
    fontSize: number;
    highlightMode?: "line" | "word";
  };
}

export const defaultProject = (): KaraokeProject => ({
  songName: "",
  artist: "",
  lines: [],
  instrumentalBreaks: [],
  audioUrl: null,
  audioPath: null,
  youtubeId: null,
  stems: { vocals: null, backing: null, instruments: null },
  background: { type: "color", url: null, path: null, name: null, color: "#1a0b2e" },
  style: {
    fontFamily: "'Inter', sans-serif",
    activeColor: "#ff4fa3",
    inactiveColor: "#ffffff",
    fontSize: 48,
    highlightMode: "line",
  },
});
