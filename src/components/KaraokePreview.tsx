import { useEffect, useRef, useState } from "react";
import type { KaraokeProject } from "@/lib/karaoke-types";
import { getPrimaryAudioSource, type StemKey } from "@/lib/audio-source";
import { lineProgress } from "@/lib/word-timing";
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

  const activeIdx = (() => {
    let idx = -1;
    project.lines.forEach((l, i) => {
      if (l.time !== null && l.time <= currentTime) idx = i;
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
      currentTime,
      end,
      project.style.highlightMode === "word",
    );
  })();

  const activeBreak = project.instrumentalBreaks?.find(
    (item) => currentTime >= item.start && (item.end === null || currentTime < item.end),
  );
  const breakProgress = activeBreak
    ? Math.min(
        1,
        Math.max(
          0,
          (currentTime - activeBreak.start) /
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
      {primarySource && (
        <audio
          ref={mainRef}
          src={primarySource.url}
          controls
          className="absolute bottom-0 left-0 w-full"
        />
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
