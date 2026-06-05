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
      const audioBuf = await ctx.decodeAudioData(buf.slice(0));
      const duration = audioBuf.duration;
      const sr = audioBuf.sampleRate;
      const usingVocals = !!project.stems.vocals?.url;

      // Downmix to mono
      const numCh = audioBuf.numberOfChannels;
      const mono = new Float32Array(audioBuf.length);
      for (let c = 0; c < numCh; c++) {
        const ch = audioBuf.getChannelData(c);
        for (let i = 0; i < ch.length; i++) mono[i] += ch[i] / numCh;
      }
      ctx.close();

      // RMS envelope at 20ms hops
      const hopMs = 20;
      const hop = Math.floor(sr * hopMs / 1000);
      const winLen = Math.floor(sr * 0.04); // 40ms window
      const frames = Math.floor((mono.length - winLen) / hop);
      const rms = new Float32Array(frames);
      for (let i = 0; i < frames; i++) {
        let s = 0;
        const start = i * hop;
        for (let j = 0; j < winLen; j++) {
          const v = mono[start + j];
          s += v * v;
        }
        rms[i] = Math.sqrt(s / winLen);
      }

      // Smooth (moving average ~120ms)
      const smW = 6;
      const sm = new Float32Array(frames);
      for (let i = 0; i < frames; i++) {
        let s = 0, n = 0;
        for (let k = -smW; k <= smW; k++) {
          const j = i + k;
          if (j >= 0 && j < frames) { s += rms[j]; n++; }
        }
        sm[i] = s / n;
      }

      // Noise floor & threshold via histogram percentiles
      const sorted = Float32Array.from(sm).sort();
      const pct = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
      const noise = pct(0.2);
      const peak = pct(0.95);
      // Vocals-only stems have lots of silence -> lower threshold works
      const thresh = usingVocals
        ? Math.max(noise * 2.5, noise + (peak - noise) * 0.12)
        : noise + (peak - noise) * 0.35;

      // Voiced frames -> contiguous segments
      const minVoicedFrames = Math.floor(120 / hopMs); // 120ms min sound
      const minGapFrames = Math.floor(250 / hopMs);    // 250ms silence between lines
      type Seg = { start: number; end: number; energy: number };
      const segs: Seg[] = [];
      let i = 0;
      while (i < frames) {
        if (sm[i] > thresh) {
          const s = i;
          while (i < frames && sm[i] > thresh) i++;
          // Allow short gaps
          while (i < frames) {
            let gap = 0;
            while (i + gap < frames && sm[i + gap] <= thresh && gap < minGapFrames) gap++;
            if (gap < minGapFrames && i + gap < frames) {
              i += gap;
              while (i < frames && sm[i] > thresh) i++;
            } else break;
          }
          const e = i;
          if (e - s >= minVoicedFrames) {
            let energy = 0;
            for (let k = s; k < e; k++) energy += sm[k];
            segs.push({ start: s, end: e, energy });
          }
        } else {
          i++;
        }
      }

      const N = project.lines.length;
      let times: number[];
      let mode: "vad" | "merged" | "fallback";

      const frameToSec = (f: number) => +(f * hopMs / 1000).toFixed(2);

      if (segs.length >= N) {
        // Pick the N strongest segments, then sort by time
        const top = [...segs].sort((a, b) => b.energy - a.energy).slice(0, N);
        top.sort((a, b) => a.start - b.start);
        times = top.map((s) => frameToSec(s.start));
        mode = "vad";
      } else if (segs.length > 0) {
        // Distribute lines weighted by syllable count across the available voiced spans
        const weights = project.lines.map((l) => {
          const t = l.text.toLowerCase();
          const syl = (t.match(/[aeiouy]+/g) || []).length;
          const w = t.split(/\s+/).filter(Boolean).length;
          return Math.max(1, syl || w);
        });
        const totalWeight = weights.reduce((s, w) => s + w, 0);
        const totalVoiced = segs.reduce((s, g) => s + (g.end - g.start), 0);
        times = [];
        let segIdx = 0;
        let withinSeg = 0;
        let cursor = segs[0].start;
        for (let k = 0; k < N; k++) {
          times.push(frameToSec(cursor));
          const advance = (weights[k] / totalWeight) * totalVoiced;
          let remaining = advance;
          while (remaining > 0 && segIdx < segs.length) {
            const segLen = segs[segIdx].end - segs[segIdx].start;
            const space = segLen - withinSeg;
            if (remaining < space) {
              withinSeg += remaining;
              cursor = segs[segIdx].start + withinSeg;
              remaining = 0;
            } else {
              remaining -= space;
              segIdx++;
              withinSeg = 0;
              if (segIdx < segs.length) cursor = segs[segIdx].start;
            }
          }
        }
        mode = "merged";
      } else {
        // Pure fallback: weighted proportional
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
        times = project.lines.map((_, k) => {
          const t = cursor;
          cursor += (weights[k] / total) * usable;
          return +t.toFixed(2);
        });
        mode = "fallback";
      }

      const lines = project.lines.map((l, k) => ({ ...l, time: times[k] ?? null }));
      setProject({ ...project, lines });
      setNextIdx(project.lines.length);
      toast.success(
        mode === "vad"
          ? `Auto-synced from ${usingVocals ? "vocal stem" : "audio"} — tap a line to fine-tune`
          : mode === "merged"
          ? "Auto-synced (distributed across voiced sections)"
          : "Auto-synced (rough estimate — upload a vocal stem for best results)",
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
