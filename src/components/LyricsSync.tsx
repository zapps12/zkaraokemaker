import { useCallback, useEffect, useRef, useState } from "react";
import type { KaraokeProject } from "@/lib/karaoke-types";
import { Button } from "@/components/ui/button";
import { Play, Pause, SkipBack, RotateCcw, Check, Wand2, Coffee, Mic, MicOff } from "lucide-react";
import { toast } from "sonner";
import { getPrimaryAudioSource, getSyncAudioSource, type StemKey } from "@/lib/audio-source";
import { decodeToMono, encodeWavBase64, sliceChunk } from "@/lib/audio-wav";
import { alignLyricsChunk } from "@/lib/lyric-align.functions";
import { ensureWords, withWords } from "@/lib/word-timing";
import { snapLinesToAudio } from "@/lib/onset-snap";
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
  const [syncElapsed, setSyncElapsed] = useState(0);

  useEffect(() => {
    if (!syncing) return;
    const began = Date.now();
    setSyncElapsed(0);
    const timer = window.setInterval(() => setSyncElapsed(Math.floor((Date.now() - began) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [syncing]);

  const heuristicSync = async () => {
    if (!project.lines.length) return;
    if (!syncSource) {
      toast.error("Upload audio or stems first");
      return;
    }
    setSyncing(true);
    try {
      const res = await fetch(syncSource.url);
      const buf = await res.arrayBuffer();
      const Ctx: typeof AudioContext =
        (
          window as unknown as {
            AudioContext: typeof AudioContext;
            webkitAudioContext?: typeof AudioContext;
          }
        ).AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      const audioBuf = await ctx.decodeAudioData(buf.slice(0));
      const duration = audioBuf.duration;
      const sr = audioBuf.sampleRate;

      const numCh = audioBuf.numberOfChannels;
      const mono = new Float32Array(audioBuf.length);
      for (let c = 0; c < numCh; c++) {
        const ch = audioBuf.getChannelData(c);
        for (let i = 0; i < ch.length; i++) mono[i] += ch[i] / numCh;
      }
      ctx.close();

      const lineWeights = project.lines.map((line) => {
        const words = line.text.trim().split(/\s+/).filter(Boolean).length;
        const syllables = (line.text.toLowerCase().match(/[aeiouy]+/g) || []).length;
        return Math.max(1, Math.max(words, syllables * 0.75));
      });
      const totalWeight = lineWeights.reduce((sum, weight) => sum + weight, 0);
      const intro = Math.min(
        syncSource.kind === "stem" && syncSource.key === "vocals" ? 4 : 10,
        Math.max(0.8, duration * 0.035),
      );
      const outro = Math.min(8, duration * 0.04);
      const usableDuration = Math.max(1, duration - intro - outro);
      let expectedCursor = intro;
      const expectedTimes = lineWeights.map((weight) => {
        const t = expectedCursor;
        expectedCursor += (weight / totalWeight) * usableDuration;
        return t;
      });

      const hopMs = 25;
      const hop = Math.max(1, Math.floor((sr * hopMs) / 1000));
      const winLen = Math.max(hop * 2, Math.floor(sr * 0.08));
      const frames = Math.max(1, Math.floor((mono.length - winLen) / hop));
      const energy = new Float32Array(frames);
      const transient = new Float32Array(frames);
      const zeroCross = new Float32Array(frames);

      for (let i = 0; i < frames; i++) {
        const start = i * hop;
        let rms = 0;
        let diff = 0;
        let zc = 0;
        let prev = mono[start] || 0;
        for (let j = 0; j < winLen; j++) {
          const v = mono[start + j] || 0;
          rms += v * v;
          diff += Math.abs(v - prev);
          if ((v >= 0 && prev < 0) || (v < 0 && prev >= 0)) zc++;
          prev = v;
        }
        energy[i] = Math.sqrt(rms / winLen);
        transient[i] = diff / winLen;
        zeroCross[i] = zc / winLen;
      }

      const smooth = (values: Float32Array, radius: number) => {
        const out = new Float32Array(values.length);
        for (let i = 0; i < values.length; i++) {
          let sum = 0;
          let count = 0;
          for (let k = -radius; k <= radius; k++) {
            const j = i + k;
            if (j >= 0 && j < values.length) {
              sum += values[j];
              count++;
            }
          }
          out[i] = sum / count;
        }
        return out;
      };
      const normalize = (values: Float32Array) => {
        const sorted = Array.from(values).sort((a, b) => a - b);
        const pct = (p: number) =>
          sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] || 0;
        const low = pct(0.1);
        const high = pct(0.96);
        const range = Math.max(0.000001, high - low);
        return Float32Array.from(values, (v) => Math.max(0, Math.min(1, (v - low) / range)));
      };

      const e = normalize(smooth(energy, 2));
      const tr = normalize(smooth(transient, 2));
      const z = normalize(smooth(zeroCross, 4));
      const novelty = new Float32Array(frames);
      for (let i = 1; i < frames; i++) {
        const attack = Math.max(0, e[i] - e[i - 1]) * 2.1;
        const articulation = Math.max(0, tr[i] - tr[i - 1]) * 1.5;
        const consonants = Math.max(0, z[i] - z[i - 1]) * 0.9;
        novelty[i] = attack + articulation + consonants + tr[i] * 0.2;
      }
      const curve = smooth(novelty, 2);
      const sortedNovelty = Array.from(curve).sort((a, b) => a - b);
      const threshold = sortedNovelty[Math.floor(sortedNovelty.length * 0.68)] || 0;
      const minGapSec = Math.max(0.45, Math.min(2.2, (duration / project.lines.length) * 0.32));
      const minGapFrames = Math.max(1, Math.floor((minGapSec * 1000) / hopMs));

      type Candidate = { time: number; strength: number };
      const candidates: Candidate[] = [];
      for (let i = minGapFrames; i < frames - minGapFrames; i++) {
        if (curve[i] < threshold) continue;
        let isPeak = true;
        for (let k = -minGapFrames; k <= minGapFrames; k++) {
          if (k !== 0 && curve[i + k] > curve[i]) {
            isPeak = false;
            break;
          }
        }
        if (!isPeak) continue;
        const t = (i * hopMs) / 1000;
        if (t < 0.5 || t > duration - 0.5) continue;
        candidates.push({ time: t, strength: curve[i] });
      }

      const extraAnchors = expectedTimes.map((time, i) => ({
        time: Math.max(0, Math.min(duration - 0.25, time)),
        strength: 0.15 + (lineWeights[i] / Math.max(...lineWeights)) * 0.15,
      }));
      const anchors = [...candidates, ...extraAnchors].sort((a, b) => a.time - b.time);

      const chosen: number[] = [];
      let searchStart = 0;
      for (let i = 0; i < project.lines.length; i++) {
        const expected = expectedTimes[i];
        const nextExpected = expectedTimes[i + 1] ?? duration - outro;
        const prevExpected = expectedTimes[i - 1] ?? 0;
        const windowStart = Math.max(
          searchStart,
          expected - Math.max(1.5, (expected - prevExpected) * 0.75),
        );
        const windowEnd = Math.min(
          duration,
          expected + Math.max(2.5, (nextExpected - expected) * 0.9),
        );
        let best = anchors.find((a) => a.time >= windowStart && a.time <= windowEnd);
        let bestScore = Number.POSITIVE_INFINITY;
        for (const anchor of anchors) {
          if (anchor.time < windowStart || anchor.time > windowEnd) continue;
          const distance =
            Math.abs(anchor.time - expected) / Math.max(1, nextExpected - prevExpected);
          const score = distance * 2.5 - anchor.strength;
          if (score < bestScore) {
            bestScore = score;
            best = anchor;
          }
        }
        const picked = best?.time ?? expected;
        const minLineGap = Math.max(0.35, Math.min(1.2, lineWeights[i] * 0.12));
        const fixed = Math.max(searchStart, Math.min(duration - 0.1, picked));
        chosen.push(+fixed.toFixed(2));
        searchStart = fixed + minLineGap;
      }

      const rough = project.lines.map((line, i) => ({ ...line, time: chosen[i] ?? null }));
      const lines = snapLinesToAudio(rough, mono, sr, duration);
      setProject({ ...project, lines });
      setNextIdx(project.lines.length);
      toast.success(`Estimated timings from ${syncSource.label} — tap any line to fine-tune`);
    } catch (e) {
      console.error(e);
      toast.error("Auto-sync failed — try again");
    } finally {
      setSyncing(false);
    }
  };

  const autoSync = async () => {
    if (!project.lines.length) return;
    if (!syncSource) {
      toast.error("Upload audio or stems first");
      return;
    }
    setSyncing(true);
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
      let cursor = 0; // first line not yet timed
      let start = 0;
      let guard = 0;

      while (start < duration && cursor < project.lines.length && guard < 200) {
        guard++;
        const len = Math.min(CHUNK, duration - start);
        if (len < 2) break;
        setSyncStatus(`Listening to section ${guard}…`);
        const batchStart = cursor;
        const batch = project.lines.slice(batchStart, cursor + 14).map((l) => l.text);
        const wav = encodeWavBase64(sliceChunk(mono, start, len));
        const { results } = await alignLyricsChunk({
          data: {
            audioBase64: wav,
            chunkStartSec: start,
            chunkDurationSec: len,
            lines: batch,
            songName: project.songName || undefined,
            artist: project.artist || undefined,
          },
        });
        // Only advance when an audio section has actually returned, not on a timer.
        setSyncProgress((previous) => Math.max(previous ?? 10, Math.min(90, 10 + Math.floor(((start + len) / duration) * 80))));
        let lastAcceptedTime = start;
        for (const r of results) {
          const globalIdx = batchStart + r.index;
          if (globalIdx >= project.lines.length) continue;
          if (r.confidence < 0.5) continue;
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
        toast.error("Couldn't hear those lyrics — falling back to estimated timings");
        setSyncProgress(null);
        setSyncStatus("Estimating timings offline…");
        await heuristicSync();
        return;
      }

      // Fill only genuinely unmatched lines, weighted by how much is sung.
      const filled = times.slice();
      const weights = project.lines.map((line) => {
        const words = line.text.trim().split(/\s+/).filter(Boolean).length;
        const syllables = (line.text.toLowerCase().match(/[aeiouy]+/g) || []).length;
        return Math.max(1, words, syllables * 0.75);
      });
      for (let i = 0; i < filled.length; i++) {
        if (filled[i] !== null) continue;
        let prev = i - 1;
        while (prev >= 0 && filled[prev] === null) prev--;
        let next = i + 1;
        while (next < filled.length && times[next] === null) next++;
        const prevT = prev >= 0 ? (filled[prev] as number) : 0;
        const nextT = next < filled.length ? (times[next] as number) : duration;
        const gapEnd = next < filled.length ? next : filled.length;
        const totalWeight = weights
          .slice(prev + 1, gapEnd + (next < filled.length ? 1 : 0))
          .reduce((sum, weight) => sum + weight, 0);
        const elapsedWeight = weights
          .slice(prev + 1, i + 1)
          .reduce((sum, weight) => sum + weight, 0);
        filled[i] = +(
          prevT + ((nextT - prevT) * elapsedWeight) / Math.max(1, totalWeight)
        ).toFixed(2);
      }

      const aiLines = project.lines.map((l, i) => ({ ...l, time: filled[i] ?? null }));
      const snapped = snapLinesToAudio(aiLines, mono, 16000, duration).map((l, i) => {
        const wt = wordTimes[i];
        const orig = filled[i];
        if (!wt || times[i] === null || l.time === null || orig === null) return l;
        // Keep the AI's per-word rhythm, shifted by any onset snap on the line start.
        const shift = l.time - orig;
        const nextStart = filled[i + 1] ?? duration;
        const texts = l.text.trim().split(/\s+/).filter(Boolean);
        let prev = l.time;
        const words = texts.map((text, wi) => {
          if (wi === 0) return { text, time: l.time };
          const raw = wt[wi];
          if (raw === null || raw === undefined) return { text, time: null };
          const t = +(raw + shift).toFixed(2);
          if (t <= prev || t >= nextStart + shift) return { text, time: null };
          prev = t;
          return { text, time: t };
        });
        return { ...l, words };
      });
      setProject({ ...project, lines: snapped });
      setNextIdx(project.lines.length);
      setSyncProgress(100);
      setSyncStatus("Sync complete");
      toast.success(`AI synced ${timedCount}/${project.lines.length} lines — tap a line to adjust`);
    } catch (e) {
      console.error(e);
      const message = e instanceof Error ? e.message : "AI sync failed";
      toast.message(
        `${message.replace(/^Alignment failed \(\d+\):\s*/, "AI unavailable: ").slice(0, 160)} — using offline sync instead`,
      );
      setSyncProgress(null);
      setSyncStatus("Estimating timings offline…");
      await heuristicSync();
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
