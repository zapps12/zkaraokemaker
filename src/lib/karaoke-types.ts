export interface SyncedLine {
  text: string;
  time: number | null; // seconds
}

export interface StemFile {
  name: string;
  url: string;
  enabled: boolean;
  volume: number; // 0..1
}

export interface KaraokeProject {
  songName: string;
  artist: string;
  lines: SyncedLine[];
  audioUrl: string | null;
  stems: {
    vocals: StemFile | null;
    backing: StemFile | null;
    instruments: StemFile | null;
  };
  background: {
    type: "color" | "image" | "video";
    url: string | null;
    color: string;
  };
  style: {
    fontFamily: string;
    activeColor: string;
    inactiveColor: string;
    fontSize: number;
  };
}

export const defaultProject = (): KaraokeProject => ({
  songName: "",
  artist: "",
  lines: [],
  audioUrl: null,
  stems: { vocals: null, backing: null, instruments: null },
  background: { type: "color", url: null, color: "#1a0b2e" },
  style: {
    fontFamily: "'Inter', sans-serif",
    activeColor: "#ff4fa3",
    inactiveColor: "#ffffff",
    fontSize: 48,
  },
});
