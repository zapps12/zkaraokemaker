import { useEffect, useRef, useState } from "react";
import type { KaraokeProject } from "@/lib/karaoke-types";

interface Props {
  project: KaraokeProject;
}

export function KaraokePreview({ project }: Props) {
  const mainRef = useRef<HTMLAudioElement>(null);
  const vocalsRef = useRef<HTMLAudioElement>(null);
  const backingRef = useRef<HTMLAudioElement>(null);
  const instrRef = useRef<HTMLAudioElement>(null);
  const bgVideoRef = useRef<HTMLVideoElement>(null);

  const [currentTime, setCurrentTime] = useState(0);
  const [playing, setPlaying] = useState(false);

  // Sync stem audios to main audio
  useEffect(() => {
    const main = mainRef.current;
    if (!main) return;
    const onTime = () => setCurrentTime(main.currentTime);
    const onPlay = () => {
      setPlaying(true);
      [vocalsRef, backingRef, instrRef].forEach((r) => {
        if (r.current) {
          r.current.currentTime = main.currentTime;
          r.current.play().catch(() => {});
        }
      });
      bgVideoRef.current?.play().catch(() => {});
    };
    const onPause = () => {
      setPlaying(false);
      [vocalsRef, backingRef, instrRef].forEach((r) => r.current?.pause());
      bgVideoRef.current?.pause();
    };
    const onSeek = () => {
      [vocalsRef, backingRef, instrRef].forEach((r) => {
        if (r.current) r.current.currentTime = main.currentTime;
      });
    };
    main.addEventListener("timeupdate", onTime);
    main.addEventListener("play", onPlay);
    main.addEventListener("pause", onPause);
    main.addEventListener("seeked", onSeek);
    return () => {
      main.removeEventListener("timeupdate", onTime);
      main.removeEventListener("play", onPlay);
      main.removeEventListener("pause", onPause);
      main.removeEventListener("seeked", onSeek);
    };
  }, [project.audioUrl]);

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
  }, [project.stems]);

  const activeIdx = (() => {
    let idx = -1;
    project.lines.forEach((l, i) => {
      if (l.time !== null && l.time <= currentTime) idx = i;
    });
    return idx;
  })();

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
            playsInline
          />
        )}
        <div className="absolute inset-0 bg-black/40" />
      </div>

      {/* Lyrics */}
      <div className="absolute inset-0 flex flex-col items-center justify-center px-8 text-center">
        {project.lines.length === 0 ? (
          <p className="text-white/60 text-sm">Add lyrics to see them here</p>
        ) : (
          <div className="flex flex-col gap-2 max-w-3xl" style={{ fontFamily: project.style.fontFamily }}>
            {[-1, 0, 1].map((offset) => {
              const i = activeIdx + offset;
              const line = project.lines[i];
              if (!line) return <div key={offset} style={{ height: project.style.fontSize }} />;
              const isActive = offset === 0;
              return (
                <div
                  key={offset}
                  className="karaoke-line font-bold leading-tight"
                  style={{
                    fontSize: isActive ? project.style.fontSize : project.style.fontSize * 0.7,
                    color: isActive ? project.style.activeColor : project.style.inactiveColor,
                    opacity: isActive ? 1 : 0.55,
                    transform: isActive ? "scale(1.02)" : "scale(1)",
                    textShadow: "0 2px 20px rgba(0,0,0,0.7)",
                  }}
                >
                  {line.text}
                </div>
              );
            })}
          </div>
        )}

        {(project.songName || project.artist) && (
          <div className="absolute bottom-4 left-4 text-left text-white/80">
            <div className="text-sm font-semibold">{project.songName}</div>
            <div className="text-xs opacity-80">{project.artist}</div>
          </div>
        )}
      </div>

      {/* Audio elements */}
      {project.audioUrl && (
        <audio ref={mainRef} src={project.audioUrl} controls className="absolute bottom-0 left-0 w-full" />
      )}
      {project.stems.vocals && <audio ref={vocalsRef} src={project.stems.vocals.url} />}
      {project.stems.backing && <audio ref={backingRef} src={project.stems.backing.url} />}
      {project.stems.instruments && <audio ref={instrRef} src={project.stems.instruments.url} />}

      {!project.audioUrl && (
        <div className="absolute inset-x-0 bottom-0 bg-black/60 p-3 text-center text-xs text-white/70">
          Upload an audio file to enable playback
        </div>
      )}
    </div>
  );
}
