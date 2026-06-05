import { useEffect, useRef, useState } from "react";
import type { KaraokeProject } from "@/lib/karaoke-types";
import { Button } from "@/components/ui/button";
import { Play, Pause, SkipBack, RotateCcw, Check, Wand2 } from "lucide-react";
import { toast } from "sonner";

interface Props {
  project: KaraokeProject;
  setProject: (p: KaraokeProject) => void;
}

export function LyricsSync({ project, setProject }: Props) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [nextIdx, setNextIdx] = useState(0);

  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    const onTime = () => setTime(a.currentTime);
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    a.addEventListener("timeupdate", onTime);
    a.addEventListener("play", onPlay);
    a.addEventListener("pause", onPause);
    return () => {
      a.removeEventListener("timeupdate", onTime);
      a.removeEventListener("play", onPlay);
      a.removeEventListener("pause", onPause);
    };
  }, [project.audioUrl]);

  const togglePlay = () => {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) a.play();
    else a.pause();
  };

  const markCurrent = () => {
    if (nextIdx >= project.lines.length) return;
    const lines = project.lines.map((l, i) =>
      i === nextIdx ? { ...l, time } : l,
    );
    setProject({ ...project, lines });
    setNextIdx(nextIdx + 1);
  };

  const resetSync = () => {
    setProject({
      ...project,
      lines: project.lines.map((l) => ({ ...l, time: null })),
    });
    setNextIdx(0);
  };

  const [syncing, setSyncing] = useState(false);

  const autoSync = async () => {
    if (!project.lines.length) return;
    // Prefer vocals stem if available — vocal onsets line up with lyric lines
    const sourceUrl = project.stems.vocals?.url || project.audioUrl;
    if (!sourceUrl) {
      toast.error("Upload audio first");
      return;
    }
    setSyncing(true);
    try {
      const res = await fetch(sourceUrl);
      const buf = await res.arrayBuffer();
      const Ctx: typeof AudioContext =
        (window as unknown as { AudioContext: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      const audioBuf = await ctx.decodeAudioData(buf);
      const duration = audioBuf.duration;

      // Build mono energy envelope at ~50Hz (20ms hops)
      const ch = audioBuf.getChannelData(0);
      const sr = audioBuf.sampleRate;
      const hop = Math.floor(sr * 0.02);
      const frames = Math.floor(ch.length / hop);
      const env = new Float32Array(frames);
      for (let i = 0; i < frames; i++) {
        let s = 0;
        const start = i * hop;
        for (let j = 0; j < hop; j++) s += Math.abs(ch[start + j] || 0);
        env[i] = s / hop;
      }

      // Smooth + derivative for onset strength
      const smooth = new Float32Array(frames);
      const win = 3;
      for (let i = 0; i < frames; i++) {
        let s = 0, n = 0;
        for (let k = -win; k <= win; k++) {
          const j = i + k;
          if (j >= 0 && j < frames) { s += env[j]; n++; }
        }
        smooth[i] = s / n;
      }
      const onset = new Float32Array(frames);
      for (let i = 1; i < frames; i++) {
        onset[i] = Math.max(0, smooth[i] - smooth[i - 1]);
      }

      // Pick peaks: local max above moving-average threshold, with min spacing
      const minGapFrames = Math.floor(0.35 / 0.02); // 350ms
      const peaks: { idx: number; strength: number }[] = [];
      const avgWin = Math.floor(1.5 / 0.02);
      for (let i = 2; i < frames - 2; i++) {
        let m = 0;
        const a0 = Math.max(0, i - avgWin), a1 = Math.min(frames, i + avgWin);
        for (let j = a0; j < a1; j++) m += onset[j];
        const avg = m / (a1 - a0);
        if (
          onset[i] > avg * 1.8 &&
          onset[i] > onset[i - 1] &&
          onset[i] >= onset[i + 1] &&
          onset[i] > 0.0005
        ) {
          if (peaks.length && i - peaks[peaks.length - 1].idx < minGapFrames) {
            if (onset[i] > peaks[peaks.length - 1].strength) {
              peaks[peaks.length - 1] = { idx: i, strength: onset[i] };
            }
          } else {
            peaks.push({ idx: i, strength: onset[i] });
          }
        }
      }

      ctx.close();

      const N = project.lines.length;
      let times: number[];

      if (peaks.length >= N) {
        // Take the N strongest onsets, then sort by time
        const top = [...peaks].sort((a, b) => b.strength - a.strength).slice(0, N);
        top.sort((a, b) => a.idx - b.idx);
        times = top.map((p) => +(p.idx * 0.02).toFixed(2));
      } else {
        // Fallback: weighted distribution
        const intro = Math.min(8, duration * 0.06);
        const outro = Math.min(6, duration * 0.04);
        const usable = Math.max(1, duration - intro - outro);
        const weights = project.lines.map((l) => {
          const t = l.text.toLowerCase();
          const syl = (t.match(/[aeiouy]+/g) || []).length;
          const w = t.split(/\s+/).filter(Boolean).length;
          return Math.max(1, syl || w);
        });
        const total = weights.reduce((s, w) => s + w, 0);
        let cursor = intro;
        times = project.lines.map((_, i) => {
          const t = cursor;
          cursor += (weights[i] / total) * usable;
          return +t.toFixed(2);
        });
      }

      const lines = project.lines.map((l, i) => ({ ...l, time: times[i] ?? null }));
      setProject({ ...project, lines });
      setNextIdx(project.lines.length);
      toast.success(
        peaks.length >= N
          ? "Auto-synced from vocal onsets — fine-tune by tapping a line"
          : "Auto-synced (fallback) — not enough vocal peaks detected; tap lines to adjust",
      );
    } catch (e) {
      console.error(e);
      toast.error("Auto-sync failed — try again");
    } finally {
      setSyncing(false);
    }
  };



  const jumpToLine = (i: number) => {
    const t = project.lines[i].time;
    if (t !== null && audioRef.current) audioRef.current.currentTime = t;
  };

  // Keyboard: space marks current line
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space" && (e.target as HTMLElement).tagName !== "TEXTAREA" && (e.target as HTMLElement).tagName !== "INPUT") {
        e.preventDefault();
        markCurrent();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [nextIdx, time, project.lines]);

  if (!project.audioUrl) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-card/50 p-8 text-center text-muted-foreground">
        Upload an audio file in step 1 to start syncing
      </div>
    );
  }
  if (project.lines.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-card/50 p-8 text-center text-muted-foreground">
        Paste lyrics in step 1 to start syncing
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <audio ref={audioRef} src={project.audioUrl} className="w-full" controls />

      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={togglePlay} size="sm" variant="secondary">
          {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
          {playing ? "Pause" : "Play"}
        </Button>
        <Button onClick={markCurrent} className="bg-gradient-brand text-white" size="sm">
          <Check className="size-4" /> Mark line ({nextIdx + 1}/{project.lines.length}) — Space
        </Button>
        <Button onClick={() => audioRef.current && (audioRef.current.currentTime = Math.max(0, time - 3))} size="sm" variant="ghost">
          <SkipBack className="size-4" /> -3s
        </Button>
        <Button onClick={autoSync} disabled={syncing} size="sm" variant="secondary" className="gap-1">
          <Wand2 className="size-4" /> {syncing ? "Analyzing…" : "Auto-sync"}
        </Button>
        <Button onClick={resetSync} size="sm" variant="ghost">
          <RotateCcw className="size-4" /> Reset
        </Button>

        <span className="ml-auto font-mono text-sm tabular-nums text-muted-foreground">
          {time.toFixed(2)}s
        </span>
      </div>

      <div className="max-h-[420px] overflow-auto rounded-xl border border-border bg-card/40 p-3">
        {project.lines.map((line, i) => {
          const isNext = i === nextIdx;
          const isDone = line.time !== null;
          return (
            <button
              key={i}
              onClick={() => jumpToLine(i)}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition ${
                isNext ? "bg-primary/20 ring-1 ring-primary" : "hover:bg-muted/50"
              }`}
            >
              <span className="w-12 shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
                {isDone ? `${line.time!.toFixed(2)}s` : "—"}
              </span>
              <span className={isDone ? "text-foreground" : "text-muted-foreground"}>
                {line.text}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
