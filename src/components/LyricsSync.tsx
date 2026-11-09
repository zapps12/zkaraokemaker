import { useCallback, useEffect, useRef, useState } from "react";
import type { KaraokeProject } from "@/lib/karaoke-types";
import { Button } from "@/components/ui/button";
import { Play, Pause, SkipBack, RotateCcw, Check, Wand2, Coffee, Mic, MicOff } from "lucide-react";
import { toast } from "sonner";
import { getPrimaryAudioSource, getSyncAudioSource, type StemKey } from "@/lib/audio-source";
import { decodeToMono, encodeWavBase64, sliceChunk } from "@/lib/audio-wav";
import { alignLyricsChunk } from "@/lib/lyric-align.functions";
import { ensureWords, withWords } from "@/lib/word-timing";
import { applyConfirmedLyricTiming } from "@/lib/confirmed-lyric-timing";
import { isFatalSyncError, runWithRetry } from "@/lib/retry-chunk";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";

interface Props {
  project: KaraokeProject;
  setProject: (p: KaraokeProject) => void;
}

export function LyricsSync({ project, setProject }: Props) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const vocalsRef = useRef<HTMLAudioElement>(null);
  const backingRef = useRef<HTMLAudioElement>(null);
  const instrRef = useRef<HTMLAudioElement>(null);
  const lyricsListRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<Array<HTMLDivElement | HTMLButtonElement | null>>([]);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [nextIdx, setNextIdx] = useState(0);
  const playbackSource = getPrimaryAudioSource(project);
  const syncSource = getSyncAudioSource(project);
  const primaryStemKey = playbackSource?.kind === "stem" ? playbackSource.key : null;

  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    const onTime = () => setTime(a.currentTime);
    const getStemRefs = (): Array<[StemKey, typeof vocalsRef]> => [
      ["vocals", vocalsRef],
      ["backing", backingRef],
      ["instruments", instrRef],
    ];
    const onPlay = () => {
      setPlaying(true);
      getStemRefs().forEach(([key, ref]) => {
        if (key !== primaryStemKey && ref.current) {
          ref.current.currentTime = a.currentTime;
          ref.current.play().catch(() => undefined);
        }
      });
    };
    const onPause = () => {
      setPlaying(false);
      getStemRefs().forEach(([, ref]) => ref.current?.pause());
    };
    const onSeek = () => {
      getStemRefs().forEach(([key, ref]) => {
        if (key !== primaryStemKey && ref.current) ref.current.currentTime = a.currentTime;
      });
    };
    a.addEventListener("timeupdate", onTime);
    a.addEventListener("play", onPlay);
    a.addEventListener("pause", onPause);
    a.addEventListener("seeked", onSeek);
    return () => {
      a.removeEventListener("timeupdate", onTime);
      a.removeEventListener("play", onPlay);
      a.removeEventListener("pause", onPause);
      a.removeEventListener("seeked", onSeek);
    };
  }, [playbackSource?.url, primaryStemKey]);

  useEffect(() => {
    const map = [
      [vocalsRef, project.stems.vocals],
      [backingRef, project.stems.backing],
      [instrRef, project.stems.instruments],
    ] as const;
    map.forEach(([ref, stem]) => {
      if (ref.current) {
        ref.current.volume = stem ? (stem.enabled ? stem.volume : 0) : 0;
        ref.current.muted = !stem?.enabled;
      }
    });
    if (audioRef.current && playbackSource?.kind === "stem") {
      audioRef.current.volume = playbackSource.stem.enabled ? playbackSource.stem.volume : 0;
      audioRef.current.muted = !playbackSource.stem.enabled;
    }
  }, [project.stems, playbackSource]);

  const togglePlay = () => {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) a.play();
    else a.pause();
  };

  const wordMode = project.style.highlightMode === "word";

  // Flat list of every word position, used when marking word by word.
  const wordSlots = wordMode
    ? project.lines.flatMap((line, li) =>
        ensureWords(line).map((w, wi) => ({ li, wi, text: w.text, time: w.time })),
      )
    : [];
  const nextWordSlot = wordSlots.findIndex((s) => s.time === null);

  const setHighlightMode = (mode: "line" | "word") => {
    setProject({
      ...project,
      style: { ...project.style, highlightMode: mode },
      lines: mode === "word" ? withWords(project.lines) : project.lines,
    });
  };

  // Auto-scroll: keep the next line/word visible inside the lyric list only.
  // Scrolls the list container directly (never scrollIntoView, which also
  // scrolls the page).
  const scrollTargetIdx = wordMode
    ? (nextWordSlot >= 0 ? wordSlots[nextWordSlot].li : project.lines.length - 1)
    : nextIdx;
  useEffect(() => {
    const list = lyricsListRef.current;
    const target = lineRefs.current[scrollTargetIdx];
    if (!list || !target) return;
    // Measure relative to the list itself (offsetTop is relative to the
    // nearest positioned ancestor, which is NOT the list).
    const listRect = list.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const offsetInList = targetRect.top - listRect.top + list.scrollTop;
    const top = offsetInList - list.clientHeight / 2 + targetRect.height / 2;
    const max = list.scrollHeight - list.clientHeight;
    list.scrollTo({ top: Math.min(max, Math.max(0, top)), behavior: "smooth" });
  }, [scrollTargetIdx]);

  const markCurrent = useCallback(() => {
    const time = audioRef.current?.currentTime ?? 0;
    const openBreakIndex = project.instrumentalBreaks?.findIndex((item) => item.end === null) ?? -1;
    const baseProject = openBreakIndex >= 0
      ? {
          ...project,
          instrumentalBreaks: project.instrumentalBreaks?.map((item, index) =>
            index === openBreakIndex ? { ...item, end: time } : item,
          ),
        }
      : project;
    if (wordMode) {
      const slot = nextWordSlot;
      if (slot < 0) return;
      const { li, wi } = wordSlots[slot];
      const lines = baseProject.lines.map((l, i) => {
        if (i !== li) return l;
        const words = ensureWords(l).map((w, j) => (j === wi ? { ...w, time } : w));
        return { ...l, words, time: wi === 0 ? time : (l.time ?? time) };
      });
      setProject({ ...baseProject, lines });
      return;
    }
    if (nextIdx >= project.lines.length) return;
    const lines = baseProject.lines.map((l, i) => (i === nextIdx ? { ...l, time } : l));
    setProject({ ...baseProject, lines });
    setNextIdx(nextIdx + 1);
  }, [nextIdx, nextWordSlot, project, setProject, wordMode, wordSlots]);

  // ---------- Live karaoke: your voice on the mic triggers marks ----------
  const [liveOn, setLiveOn] = useState(false);
  const [voiceEndsBreak, setVoiceEndsBreak] = useState(true);
  const [micLevel, setMicLevel] = useState(0);
  const [liveSnapshot, setLiveSnapshot] = useState<{
    lines: KaraokeProject["lines"];
    instrumentalBreaks: KaraokeProject["instrumentalBreaks"];
    nextIdx: number;
  } | null>(null);
  const [pendingKeep, setPendingKeep] = useState(false);
  const liveRef = useRef<{ stream: MediaStream; ctx: AudioContext; raf: number } | null>(null);
  const markRef = useRef(markCurrent);
  markRef.current = markCurrent;
  const liveCfg = useRef({ voiceEndsBreak, wordMode, hasOpenBreak: false });
  liveCfg.current = {
    voiceEndsBreak,
    wordMode,
    hasOpenBreak: !!project.instrumentalBreaks?.some((b) => b.end === null),
  };

  const stopLive = useCallback((askKeep: boolean) => {
    const l = liveRef.current;
    if (l) {
      cancelAnimationFrame(l.raf);
      l.stream.getTracks().forEach((t) => t.stop());
      l.ctx.close().catch(() => undefined);
      liveRef.current = null;
    }
    setLiveOn(false);
    setMicLevel(0);
    audioRef.current?.pause();
    if (askKeep) setPendingKeep(true);
  }, []);

  const startLive = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      const ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      let floor = 0.01;
      let quietSince = performance.now();
      let lastMark = 0;
      let voiced = false;
      let frame = 0;
      const tick = () => {
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        const rms = Math.sqrt(sum / buf.length);
        const now = performance.now();
        const threshold = Math.max(floor * 3, 0.02);
        const cfg = liveCfg.current;
        const gap = cfg.wordMode ? 110 : 320;
        if (rms > threshold) {
          if (!voiced && now - quietSince > gap && now - lastMark > 150) {
            const blockedByBreak = cfg.hasOpenBreak && !cfg.voiceEndsBreak;
            if (!blockedByBreak && audioRef.current && !audioRef.current.paused) {
              markRef.current();
              lastMark = now;
            }
          }
          voiced = true;
        } else {
          if (voiced) quietSince = now;
          voiced = false;
          floor = floor * 0.98 + rms * 0.02;
        }
        if (++frame % 4 === 0) setMicLevel(Math.min(1, rms / (threshold * 2)));
        if (liveRef.current) liveRef.current.raf = requestAnimationFrame(tick);
      };
      liveRef.current = { stream, ctx, raf: 0 };
      setLiveSnapshot({
        lines: project.lines,
        instrumentalBreaks: project.instrumentalBreaks,
        nextIdx,
      });
      setPendingKeep(false);
      setLiveOn(true);
      liveRef.current.raf = requestAnimationFrame(tick);
      audioRef.current?.play().catch(() => undefined);
      toast.success("Live karaoke on — sing along! Headphones work best.");
    } catch {
      toast.error("Couldn't use your microphone. Allow mic access and try again.");
    }
  };

  useEffect(() => () => stopLive(false), [stopLive]);

  const keepLive = () => {
    setPendingKeep(false);
    setLiveSnapshot(null);
    toast.success("Timings kept");
  };
  const discardLive = () => {
    if (liveSnapshot) {
      setProject({
        ...project,
        lines: liveSnapshot.lines,
        instrumentalBreaks: liveSnapshot.instrumentalBreaks,
      });
      setNextIdx(liveSnapshot.nextIdx);
    }
    setPendingKeep(false);
    setLiveSnapshot(null);
  };


  const startInstrumentalBreak = () => {
    if (project.instrumentalBreaks?.some((item) => item.end === null)) return;
    setProject({
      ...project,
      instrumentalBreaks: [
        ...(project.instrumentalBreaks ?? []),
        { id: `${Date.now()}`, start: time, end: null },
      ],
    });
  };


  const resetSync = () => {
    setProject({
      ...project,
      instrumentalBreaks: [],
      lines: project.lines.map((l) => ({
        ...l,
        time: null,
        words: l.words ? l.words.map((w) => ({ ...w, time: null })) : undefined,
      })),
    });
    setNextIdx(0);
  };

  const [syncing, setSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState("");
  const [syncProgress, setSyncProgress] = useState<number | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncElapsed, setSyncElapsed] = useState(0);

  useEffect(() => {
    if (!syncing) return;
    const began = Date.now();
    setSyncElapsed(0);
    const timer = window.setInterval(() => setSyncElapsed(Math.floor((Date.now() - began) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [syncing]);

  // Keep the phone screen awake while syncing; a locked screen kills the AI request.
  // When the page comes back after being hidden, retry the current section at once.
  const abortSectionRef = useRef<((reason: string) => void) | null>(null);
  useEffect(() => {
    if (!syncing) return;
    type WakeLock = { release: () => Promise<void> };
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<WakeLock> } };
    let lock: WakeLock | null = null;
    let hiddenAt = 0;
    const acquire = () => {
      nav.wakeLock?.request("screen").then((l) => { lock = l; }).catch(() => undefined);
    };
    acquire();
    const onVisibility = () => {
      if (document.hidden) {
        hiddenAt = Date.now();
        return;
      }
      acquire();
      if (hiddenAt && Date.now() - hiddenAt > 3000) abortSectionRef.current?.("Page was in the background");
      hiddenAt = 0;
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      lock?.release().catch(() => undefined);
    };
  }, [syncing]);

  const autoSync = async () => {
    if (!project.lines.length) return;
    if (!syncSource) {
      toast.error("Upload audio or stems first");
      return;
    }
    setSyncing(true);
    setSyncError(null);
    setSyncProgress(0);
    setSyncStatus("Loading audio…");
    try {
      const { data: mono, duration } = await decodeToMono(syncSource.url);
      setSyncProgress(10);

      const CHUNK = 40;
      const OVERLAP = 6;
      const STEP = CHUNK - OVERLAP;
      const times: Array<number | null> = project.lines.map(() => null);
      const confidences = project.lines.map(() => 0);
      const wordTimes: Array<Array<number | null> | undefined> = project.lines.map(() => undefined);
      // Resume after an earlier sync stopped part-way: continue from the first
      // untimed line instead of re-listening to the whole song.
      const firstUntimed = project.lines.findIndex((l) => l.time === null);
      const resumeFrom = firstUntimed > 0 ? project.lines[firstUntimed - 1].time : null;
      let cursor = firstUntimed > 0 ? firstUntimed : 0; // first line not yet timed
      let start = resumeFrom !== null ? Math.max(0, resumeFrom - 1.5) : 0;
      let guard = 0;
      let stoppedEarly: string | null = null;

      while (start < duration && cursor < project.lines.length && guard < 200) {
        guard++;
        const len = Math.min(CHUNK, duration - start);
        if (len < 2) break;
        setSyncStatus(`Listening to section ${guard}…`);
        const batchStart = cursor;
        const batch = project.lines.slice(batchStart, cursor + 14).map((l) => l.text);
        const wav = encodeWavBase64(sliceChunk(mono, start, len));
        const sectionNo = guard;
        let results: Awaited<ReturnType<typeof alignLyricsChunk>>["results"];
        try {
          ({ results } = await runWithRetry(
            () =>
              alignLyricsChunk({
                data: {
                  audioBase64: wav,
                  chunkStartSec: start,
                  chunkDurationSec: len,
                  lines: batch,
                  songName: project.songName || undefined,
                  artist: project.artist || undefined,
                },
              }),
            {
              attempts: 3,
              timeoutMs: 110_000,
              isFatal: isFatalSyncError,
              onAttemptStart: (abort) => {
                abortSectionRef.current = abort;
              },
              onRetry: (attempt) => setSyncStatus(`Section ${sectionNo} stalled — retrying (${attempt + 1}/3)…`),
            },
          ));
        } catch (sectionError) {
          // Keep every line already matched instead of throwing the whole sync away.
          if (times.some((t) => t !== null)) {
            stoppedEarly = sectionError instanceof Error ? sectionError.message : "AI section failed";
            break;
          }
          throw sectionError;
        } finally {
          abortSectionRef.current = null;
        }
        // Only advance when an audio section has actually returned, not on a timer.
        setSyncProgress((previous) => Math.max(previous ?? 10, Math.min(90, 10 + Math.floor(((start + len) / duration) * 80))));
        let lastAcceptedTime = start;
        for (const r of results) {
          const globalIdx = batchStart + r.index;
          if (globalIdx >= project.lines.length) continue;
          if (r.confidence < 0.7) continue;
          if (times[globalIdx] !== null && r.confidence <= confidences[globalIdx]) continue;
          times[globalIdx] = r.time;
          confidences[globalIdx] = r.confidence;
          wordTimes[globalIdx] = r.words;
          if (r.time > lastAcceptedTime) lastAcceptedTime = r.time;
        }
        // Advance only through lines confirmed in order, so a missed line never
        // shifts every later line onto the wrong lyric.
        while (cursor < times.length && times[cursor] !== null) cursor++;
        // Re-anchor the next excerpt just after the last line we actually heard,
        // which stops a fixed stride from drifting away from the vocal.
        const anchored = lastAcceptedTime - 1.5;
        start = Math.max(start + 5, Math.min(start + STEP, Math.max(anchored, start + 5)));
      }

      setSyncStatus("Finishing timings…");
      setSyncProgress(95);
      // Let the completed listening stage paint before local timing work.
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      // Discard contradictory matches instead of forcing them into the wrong order.
      let previousAccepted = -1;
      for (let i = 0; i < times.length; i++) {
        const candidate = times[i];
        if (candidate === null) continue;
        if (candidate <= previousAccepted + 0.08) {
          times[i] = null;
          confidences[i] = 0;
          continue;
        }
        previousAccepted = candidate;
      }

      const timedCount = times.filter((t) => t !== null).length;
      if (timedCount === 0) {
        const msg = "Couldn't match the actual lyrics. Your timings are unchanged — try clearer audio or sync manually.";
        setSyncError(msg);
        toast.error(msg);
        setSyncProgress(null);
        return;
      }

      const matchedLines = applyConfirmedLyricTiming(project.lines, times, wordTimes, duration);
      setProject({ ...project, lines: matchedLines });
      const nextUntimed = matchedLines.findIndex((line) => line.time === null);
      setNextIdx(nextUntimed < 0 ? matchedLines.length : nextUntimed);
      setSyncProgress(100);
      if (stoppedEarly) {
        const reason = /out of credits/i.test(stoppedEarly)
          ? "AI credits ran out"
          : stoppedEarly.replace(/^Alignment failed \(\d+\):\s*/, "AI unavailable: ").slice(0, 120);
        const msg = `Stopped at line ${timedCount + 1}: ${reason}. Matched ${timedCount}/${project.lines.length} lines are kept — press AI auto-sync again later to continue from there.`;
        setSyncStatus("Stopped early");
        setSyncError(msg);
        toast.warning(msg, { duration: 15000 });
      } else {
        setSyncStatus("Sync complete");
        toast.success(`Matched ${timedCount}/${project.lines.length} lyric lines — unmatched timings left unchanged`);
      }
    } catch (e) {
      console.error(e);
      const message = e instanceof Error ? e.message : "AI sync failed";
      const msg = `${message.replace(/^Alignment failed \(\d+\):\s*/, "AI unavailable: ").slice(0, 160)} — your timings are unchanged`;
      setSyncError(msg);
      toast.error(msg, { duration: 15000 });
      setSyncProgress(null);
      setSyncStatus("");
      return;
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
      if (
        e.code === "Space" &&
        (e.target as HTMLElement).tagName !== "TEXTAREA" &&
        (e.target as HTMLElement).tagName !== "INPUT"
      ) {
        e.preventDefault();
        markCurrent();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [markCurrent]);

  if (!playbackSource) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-card/50 p-8 text-center text-muted-foreground">
        Upload an audio file or stems to start syncing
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
      <audio ref={audioRef} src={playbackSource.url} className="w-full" controls />
      {project.stems.vocals && primaryStemKey !== "vocals" && (
        <audio ref={vocalsRef} src={project.stems.vocals.url} />
      )}
      {project.stems.backing && primaryStemKey !== "backing" && (
        <audio ref={backingRef} src={project.stems.backing.url} />
      )}
      {project.stems.instruments && primaryStemKey !== "instruments" && (
        <audio ref={instrRef} src={project.stems.instruments.url} />
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={togglePlay} size="sm" variant="secondary">
          {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
          {playing ? "Pause" : "Play"}
        </Button>
        <Button onClick={markCurrent} className="bg-gradient-brand text-white" size="sm">
          <Check className="size-4" />{" "}
          {wordMode
            ? `Mark word (${Math.min(
                nextWordSlot < 0 ? wordSlots.length : nextWordSlot + 1,
                wordSlots.length,
              )}/${wordSlots.length}) — Space`
            : `Mark line (${nextIdx + 1}/${project.lines.length}) — Space`}
        </Button>
        <Button
          onClick={() => audioRef.current && (audioRef.current.currentTime = Math.max(0, time - 3))}
          size="sm"
          variant="ghost"
        >
          <SkipBack className="size-4" /> -3s
        </Button>
        <Button
          onClick={startInstrumentalBreak}
          disabled={project.instrumentalBreaks?.some((item) => item.end === null)}
          size="sm"
          variant="outline"
        >
          <Coffee className="size-4" />
          {project.instrumentalBreaks?.some((item) => item.end === null)
            ? "Break active — press Space"
            : "Instrumental break"}
        </Button>
        <Button
          onClick={autoSync}
          disabled={syncing}
          size="sm"
          variant="secondary"
          className="gap-1"
        >
          {syncing ? <Wand2 className="size-4 animate-pulse" /> : <Wand2 className="size-4" />} {syncing ? "Syncing…" : "AI auto-sync"}
        </Button>
        <Button onClick={resetSync} size="sm" variant="ghost">
          <RotateCcw className="size-4" /> Reset
        </Button>

        <span className="ml-auto font-mono text-sm tabular-nums text-muted-foreground">
          {time.toFixed(2)}s
        </span>
      </div>

      {(syncing || syncProgress === 100) && (
        <div className="space-y-2" role="status" aria-live="polite">
          <div className="flex flex-wrap justify-between gap-2 text-sm text-muted-foreground">
            <span>{syncStatus}{syncing ? ` · ${syncElapsed}s elapsed` : ""}</span>
            {syncProgress !== null && <span className="font-mono tabular-nums">{syncProgress}%</span>}
          </div>
          <progress className="h-2 w-full accent-primary" aria-label="Auto-sync progress" max={100} value={syncProgress ?? undefined} />
        </div>
      )}
      {!syncing && syncError && (
        <p role="alert" className="rounded-lg border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {syncError}
        </p>
      )}

      <div className="space-y-2 rounded-lg border border-border bg-card/40 px-3 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <Button
            size="sm"
            onClick={() => (liveOn ? stopLive(true) : startLive())}
            className={liveOn ? "" : "bg-gradient-brand text-white"}
            variant={liveOn ? "destructive" : "default"}
          >
            {liveOn ? <MicOff className="size-4" /> : <Mic className="size-4" />}
            {liveOn ? "Stop live karaoke" : "Live karaoke (sing to sync)"}
          </Button>
          {liveOn && (
            <div className="h-2 w-28 overflow-hidden rounded-full bg-muted" aria-label="Mic level">
              <div
                className="h-full bg-gradient-brand transition-[width] duration-75"
                style={{ width: `${micLevel * 100}%` }}
              />
            </div>
          )}
          <div className="ml-auto flex items-center gap-2">
            <Switch id="voice-ends-break" checked={voiceEndsBreak} onCheckedChange={setVoiceEndsBreak} />
            <Label htmlFor="voice-ends-break" className="text-sm">
              Singing ends instrumental break
            </Label>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Each time you start singing a {wordMode ? "word" : "line"}, it gets stamped and highlighted. Space still works too. Use headphones so the mic only hears you.
        </p>
        {pendingKeep && (
          <div className="flex flex-wrap items-center gap-2 rounded-md bg-muted/50 px-3 py-2">
            <span className="text-sm">Keep the timings from your performance?</span>
            <Button size="sm" onClick={keepLive} className="bg-gradient-brand text-white">Keep</Button>
            <Button size="sm" variant="ghost" onClick={discardLive}>Discard</Button>
          </div>
        )}
      </div>

      <div className="flex items-center gap-3 rounded-lg border border-border bg-card/40 px-3 py-2">
        <Switch
          id="highlight-mode"
          checked={wordMode}
          onCheckedChange={(checked) => setHighlightMode(checked ? "word" : "line")}
        />
        <Label htmlFor="highlight-mode" className="text-sm">
          Highlight mode: {wordMode ? "word by word" : "whole line"}
        </Label>
        <span className="ml-auto text-xs text-muted-foreground">
          {wordMode ? "Tap Space on every word" : "Tap Space on every line"}
        </span>
      </div>

      <div ref={lyricsListRef} className="max-h-[420px] overflow-auto rounded-xl border border-border bg-card/40 p-3">
        {project.lines.map((line, i) => {
          const isDone = line.time !== null;
          if (wordMode) {
            const words = ensureWords(line);
            return (
              <div
                key={i}
                ref={(element) => { lineRefs.current[i] = element; }}
                className="flex items-start gap-3 rounded-lg px-3 py-2"
              >
                <span className="w-12 shrink-0 pt-1 font-mono text-xs text-muted-foreground tabular-nums">
                  {isDone && line.time !== null ? `${line.time.toFixed(2)}s` : "—"}
                </span>
                <div className="flex flex-wrap gap-1">
                  {words.map((w, wi) => {
                    const isNextWord =
                      nextWordSlot >= 0 &&
                      wordSlots[nextWordSlot].li === i &&
                      wordSlots[nextWordSlot].wi === wi;
                    return (
                      <button
                        key={wi}
                        onClick={() => {
                          if (w.time !== null && audioRef.current) {
                            audioRef.current.currentTime = w.time;
                            return;
                          }
                          const lines = project.lines.map((l, li) =>
                            li === i
                              ? {
                                  ...l,
                                  words: ensureWords(l).map((ww, j) =>
                                    j === wi ? { ...ww, time } : ww,
                                  ),
                                  time: wi === 0 ? time : (l.time ?? time),
                                }
                              : l,
                          );
                          setProject({ ...project, lines });
                        }}
                        className={`rounded px-1.5 py-0.5 text-sm transition ${
                          isNextWord
                            ? "bg-primary/25 ring-1 ring-primary"
                            : w.time !== null
                              ? "bg-muted/60 text-foreground"
                              : "text-muted-foreground hover:bg-muted/40"
                        }`}
                        title={w.time !== null ? `${w.time.toFixed(2)}s` : "Not timed"}
                      >
                        {w.text}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          }
          const isNext = i === nextIdx;
          return (
            <button
              key={i}
              ref={(element) => { lineRefs.current[i] = element; }}
              onClick={() => jumpToLine(i)}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition ${
                isNext ? "bg-primary/20 ring-1 ring-primary" : "hover:bg-muted/50"
              }`}
            >
              <span className="w-12 shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
                {isDone && line.time !== null ? `${line.time.toFixed(2)}s` : "—"}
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
