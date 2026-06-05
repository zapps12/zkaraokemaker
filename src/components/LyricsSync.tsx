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

  const autoSync = () => {
    const a = audioRef.current;
    if (!a || !project.lines.length) return;
    const duration = a.duration;
    if (!duration || !isFinite(duration)) {
      toast.error("Audio not loaded yet — try again in a moment");
      return;
    }
    // Lead-in (intro) and outro estimates
    const intro = Math.min(8, duration * 0.06);
    const outro = Math.min(6, duration * 0.04);
    const usable = Math.max(1, duration - intro - outro);

    // Weight each line by syllable estimate (vowel groups), fallback to word count
    const weights = project.lines.map((l) => {
      const text = l.text.toLowerCase();
      const syl = (text.match(/[aeiouy]+/g) || []).length;
      const words = text.split(/\s+/).filter(Boolean).length;
      return Math.max(1, syl || words);
    });
    const total = weights.reduce((s, w) => s + w, 0);

    let cursor = intro;
    const lines = project.lines.map((l, i) => {
      const t = cursor;
      cursor += (weights[i] / total) * usable;
      return { ...l, time: +t.toFixed(2) };
    });
    setProject({ ...project, lines });
    setNextIdx(project.lines.length);
    toast.success("Lyrics auto-synced — fine-tune by tapping a line to jump");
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
        <Button onClick={autoSync} size="sm" variant="secondary" className="gap-1">
          <Wand2 className="size-4" /> Auto-sync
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
