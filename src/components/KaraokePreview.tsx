import { useEffect, useRef, useState } from "react";
import { Mic, MicOff } from "lucide-react";
import { toast } from "sonner";
import type { KaraokeProject } from "@/lib/karaoke-types";
import { getPrimaryAudioSource, type StemKey } from "@/lib/audio-source";
import { ensureWords, lineProgress } from "@/lib/word-timing";
import { Button } from "@/components/ui/button";
import { YouTubeAudio } from "@/components/YouTubeAudio";
import logo from "@/assets/zkaraoke-logo-new.png.asset.json";

interface Props {
  project: KaraokeProject;
}

export function KaraokePreview({ project }: Props) {
  const mainRef = useRef<HTMLAudioElement>(null);
  const vocalsRef = useRef<HTMLAudioElement>(null);
  const backingRef = useRef<HTMLAudioElement>(null);
  const instrRef = useRef<HTMLAudioElement>(null);
  const bgVideoRef = useRef<HTMLVideoElement>(null);
  const primarySource = getPrimaryAudioSource(project);
  const primaryStemKey = primarySource?.kind === "stem" ? primarySource.key : null;

  const [currentTime, setCurrentTime] = useState(0);
  const [playing, setPlaying] = useState(false);

  // "Follow my voice": the mic listens while the song plays and the highlight
  // clock is driven by the singer's onsets instead of the raw audio clock.
  const [followVoice, setFollowVoice] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [voiceTime, setVoiceTime] = useState(0);
  const voiceTimeRef = useRef(0);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);

  const stopFollowVoice = () => {
    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    micStreamRef.current = null;
    void micCtxRef.current?.close().catch(() => undefined);
    micCtxRef.current = null;
    setFollowVoice(false);
    setMicLevel(0);
  };

  const startFollowVoice = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      micStreamRef.current = stream;
      const ctx = new AudioContext();
      micCtxRef.current = ctx;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const startAt = mainRef.current?.currentTime ?? 0;
      voiceTimeRef.current = startAt;
      setVoiceTime(startAt);
      setFollowVoice(true);

      const buf = new Float32Array(analyser.fftSize);
      let floor = 0.004;
      let quietMs = 1000;
      let last = performance.now();
      let frame = 0;
      const tick = () => {
        if (!micStreamRef.current) return;
        const now = performance.now();
        const dt = Math.min(0.1, (now - last) / 1000);
        last = now;
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        const rms = Math.sqrt(sum / buf.length);
        setMicLevel(Math.min(1, rms * 6));

        // Next timed anchor ahead of the voice cursor (word or line).
        const vt = voiceTimeRef.current;
        let nextAnchor: number | null = null;
        for (const line of project.lines) {
          if (line.time === null) continue;
          if (project.style.highlightMode === "word") {
            for (const w of ensureWords(line)) {
              if (w.time !== null && w.time > vt + 0.05) {
                nextAnchor = nextAnchor === null ? w.time : Math.min(nextAnchor, w.time);
              }
            }
          }
          if (line.time > vt + 0.05) {
            nextAnchor = nextAnchor === null ? line.time : Math.min(nextAnchor, line.time);
          }
        }

        const threshold = Math.max(floor * 3, 0.015);
        if (rms > threshold) {
          const wasQuiet = quietMs;
          quietMs = 0;
          // A new sung note: if we're behind the next syllable, jump to it.
          if (wasQuiet >= 180 && nextAnchor !== null && vt < nextAnchor - 0.08) {
            voiceTimeRef.current = nextAnchor;
          }
        } else {
          quietMs += dt * 1000;
          floor = floor * 0.98 + rms * 0.02;
        }

        // Between onsets the voice clock runs at real speed, but never runs
        // far past the next syllable — it waits for the singer.
        voiceTimeRef.current += dt;
        if (nextAnchor !== null) {
          voiceTimeRef.current = Math.min(voiceTimeRef.current, nextAnchor + 0.6);
        }
        setVoiceTime(voiceTimeRef.current);
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(frame);
    } catch {
      toast.error("Microphone blocked — allow mic access to use Follow my voice");
    }
  };

  useEffect(() => () => stopFollowVoice(), []);

  // Sync stem audios to main audio
  useEffect(() => {
    const main = mainRef.current;
    if (!main) return;
    const onTime = () => setCurrentTime(main.currentTime);
    const onPlay = () => {
      setPlaying(true);
      const stemRefs: Array<[StemKey, typeof vocalsRef]> = [
        ["vocals", vocalsRef],
        ["backing", backingRef],
        ["instruments", instrRef],
      ];
      stemRefs.forEach(([key, r]) => {
        if (key !== primaryStemKey && r.current) {
          r.current.currentTime = main.currentTime;
          r.current.play().catch(() => undefined);
        }
      });
      const backgroundVideo = bgVideoRef.current;
      if (backgroundVideo) {
        const bgDuration = backgroundVideo.duration;
        if (Number.isFinite(bgDuration) && bgDuration > 0) {
          backgroundVideo.currentTime = main.currentTime % bgDuration;
        }
        backgroundVideo.play().catch(() => undefined);
      }
    };
    const onPause = () => {
      setPlaying(false);
      [vocalsRef, backingRef, instrRef].forEach((r) => r.current?.pause());
      bgVideoRef.current?.pause();
    };
    const onSeek = () => {
      const stemRefs: Array<[StemKey, typeof vocalsRef]> = [
        ["vocals", vocalsRef],
        ["backing", backingRef],
        ["instruments", instrRef],
      ];
      stemRefs.forEach(([key, r]) => {
        if (key !== primaryStemKey && r.current) r.current.currentTime = main.currentTime;
      });
      const backgroundVideo = bgVideoRef.current;
      const bgDuration = backgroundVideo?.duration;
      if (backgroundVideo && Number.isFinite(bgDuration) && bgDuration && bgDuration > 0) {
        backgroundVideo.currentTime = main.currentTime % bgDuration;
      }
    };
    const onEnded = () => {
      setPlaying(false);
      bgVideoRef.current?.pause();
    };
    main.addEventListener("timeupdate", onTime);
    main.addEventListener("play", onPlay);
    main.addEventListener("pause", onPause);
    main.addEventListener("seeked", onSeek);
    main.addEventListener("ended", onEnded);
    return () => {
      main.removeEventListener("timeupdate", onTime);
      main.removeEventListener("play", onPlay);
      main.removeEventListener("pause", onPause);
      main.removeEventListener("seeked", onSeek);
      main.removeEventListener("ended", onEnded);
    };
  }, [primarySource?.url, primaryStemKey]);

  // Smooth clock: `timeupdate` only fires ~4x/second, which is too coarse for a
  // highlight that should glide across the words.
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const tick = () => {
      const main = mainRef.current;
      if (main) setCurrentTime(main.currentTime);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  useEffect(() => {
    const backgroundVideo = bgVideoRef.current;
    const main = mainRef.current;
    if (!backgroundVideo || !main || !playing) return;
    const startSyncedVideo = () => {
      if (backgroundVideo.duration > 0) {
        backgroundVideo.currentTime = main.currentTime % backgroundVideo.duration;
      }
      backgroundVideo.play().catch(() => undefined);
    };
    if (backgroundVideo.readyState >= 1) startSyncedVideo();
    else backgroundVideo.addEventListener("loadedmetadata", startSyncedVideo, { once: true });
    return () => backgroundVideo.removeEventListener("loadedmetadata", startSyncedVideo);
  }, [project.background.url, playing]);

  // Apply stem volume/enabled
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
    if (mainRef.current && primarySource?.kind === "stem") {
      mainRef.current.volume = primarySource.stem.enabled ? primarySource.stem.volume : 0;
      mainRef.current.muted = !primarySource.stem.enabled;
    }
  }, [project.stems, primarySource]);

  // When Follow my voice is on, the singer's voice drives the highlight clock.
  const displayTime = followVoice ? voiceTime : currentTime;

  const activeIdx = (() => {
    let idx = -1;
    project.lines.forEach((l, i) => {
      if (l.time !== null && l.time <= displayTime) idx = i;
    });
    return idx;
  })();

  const activeProgress = (() => {
    const activeLine = project.lines[activeIdx];
    if (!activeLine || activeLine.time === null) return 0;
    const nextTimedLine = project.lines
      .slice(activeIdx + 1)
      .find((line) => line.time !== null);
    const mediaDuration = mainRef.current?.duration;
    const fallbackEnd = typeof mediaDuration === "number" && Number.isFinite(mediaDuration)
      ? mediaDuration
      : activeLine.time + 5;
    const end = nextTimedLine?.time ?? fallbackEnd;
    return lineProgress(
      activeLine,
      displayTime,
      end,
      project.style.highlightMode === "word",
    );
  })();

  const activeBreak = project.instrumentalBreaks?.find(
    (item) => displayTime >= item.start && (item.end === null || displayTime < item.end),
  );
  const breakProgress = activeBreak
    ? Math.min(
        1,
        Math.max(
          0,
          (displayTime - activeBreak.start) /
            Math.max(0.1, (activeBreak.end ?? activeBreak.start + 4) - activeBreak.start),
        ),
      )
    : 0;

  const bg = project.background;

  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-border bg-black shadow-glow">
      {/* Background */}
      <div className="absolute inset-0" style={{ background: bg.color }}>
        {bg.type === "image" && bg.url && (
          <img src={bg.url} alt="" className="h-full w-full object-cover" />
        )}
        {bg.type === "video" && bg.url && (
          <video
            ref={bgVideoRef}
            src={bg.url}
            className="h-full w-full object-cover"
            muted
            loop
            preload="metadata"
            playsInline
          />
        )}
        <div className="absolute inset-0 bg-black/40" />
      </div>

      {/* Lyrics */}
      <div className="absolute inset-0 flex flex-col items-center justify-center px-8 text-center">
        {activeBreak ? (
          <div className="relative inline-block font-bold leading-tight" style={{ fontFamily: project.style.fontFamily, fontSize: project.style.fontSize }}>
            <div style={{ color: project.style.inactiveColor, textShadow: "0 2px 20px rgba(0,0,0,0.7)" }}>Instrumental</div>
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0"
              style={{
                color: project.style.activeColor,
                clipPath: `inset(0 ${(1 - breakProgress) * 100}% 0 0)`,
                WebkitClipPath: `inset(0 ${(1 - breakProgress) * 100}% 0 0)`,
              }}
            >
              Instrumental
            </div>
          </div>
        ) : project.lines.length === 0 ? (
          <p className="text-white/60 text-sm">Add lyrics to see them here</p>
        ) : (
          <div
            className="flex flex-col gap-2 max-w-3xl"
            style={{ fontFamily: project.style.fontFamily }}
          >
            {[-1, 0, 1].map((offset) => {
              const i = activeIdx + offset;
              const line = project.lines[i];
              if (!line) return <div key={offset} style={{ height: project.style.fontSize }} />;
              const isActive = offset === 0;
              const size = isActive ? project.style.fontSize : project.style.fontSize * 0.7;
              return (
                <div key={offset} className="relative inline-block">
                  <div
                    className="karaoke-line font-bold leading-tight"
                    style={{
                      fontSize: size,
                      color: project.style.inactiveColor,
                      opacity: isActive ? 1 : 0.55,
                      transform: isActive ? "scale(1.02)" : "scale(1)",
                      textShadow: "0 2px 20px rgba(0,0,0,0.7)",
                    }}
                  >
                    {line.text}
                  </div>
                  {isActive && (
                    <div
                      aria-hidden
                      className="pointer-events-none absolute inset-0 font-bold leading-tight"
                      style={{
                        fontSize: size,
                        color: project.style.activeColor,
                        transform: "scale(1.02)",
                        clipPath: `inset(0 ${(1 - activeProgress) * 100}% 0 0)`,
                        WebkitClipPath: `inset(0 ${(1 - activeProgress) * 100}% 0 0)`,
                        textShadow: "0 2px 20px rgba(0,0,0,0.7)",
                      }}
                    >
                      {line.text}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <img
          src={logo.url}
          alt="ZKARAOKE Maker"
          className="pointer-events-none absolute right-3 top-3 w-[22%] max-w-44 object-contain"
        />

        {(project.songName || project.artist) && (
          <div className="absolute bottom-4 left-4 text-left text-white/80">
            <div className="text-sm font-semibold">{project.songName}</div>
            <div className="text-xs opacity-80">{project.artist}</div>
          </div>
        )}
      </div>

      {/* Audio elements */}
      {primarySource?.kind === "youtube" && (
        <YouTubeAudio
          videoId={primarySource.videoId}
          mediaRef={mainRef}
          className="absolute bottom-3 left-3 aspect-video w-40 overflow-hidden rounded-md shadow-lg"
        />
      )}
      {primarySource && primarySource.kind !== "youtube" && (
        <audio
          ref={mainRef}
          src={primarySource.url}
          controls
          className="absolute bottom-0 left-0 w-full"
        />
      )}

      {/* Follow my voice toggle */}
      {primarySource && (
        <div className="absolute bottom-14 right-3 flex items-center gap-2">
          {followVoice && (
            <div className="h-1.5 w-16 overflow-hidden rounded-full bg-white/20">
              <div
                className="h-full rounded-full bg-emerald-400 transition-[width] duration-75"
                style={{ width: `${Math.round(micLevel * 100)}%` }}
              />
            </div>
          )}
          <Button
            size="sm"
            variant={followVoice ? "default" : "secondary"}
            className="gap-1.5 shadow-lg"
            onClick={() => (followVoice ? stopFollowVoice() : void startFollowVoice())}
          >
            {followVoice ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            {followVoice ? "Stop following" : "Follow my voice"}
          </Button>
        </div>
      )}
      {project.stems.vocals && primaryStemKey !== "vocals" && (
        <audio ref={vocalsRef} src={project.stems.vocals.url} />
      )}
      {project.stems.backing && primaryStemKey !== "backing" && (
        <audio ref={backingRef} src={project.stems.backing.url} />
      )}
      {project.stems.instruments && primaryStemKey !== "instruments" && (
        <audio ref={instrRef} src={project.stems.instruments.url} />
      )}

      {!primarySource && (
        <div className="absolute inset-x-0 bottom-0 bg-black/60 p-3 text-center text-xs text-white/70">
          Upload an audio file or stems to enable playback
        </div>
      )}
    </div>
  );
}
