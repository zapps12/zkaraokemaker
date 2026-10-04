import { useEffect, useLayoutEffect, useRef, type MutableRefObject } from "react";

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiPromise: Promise<any> | null = null;
function loadYouTubeApi(): Promise<any> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve(window.YT);
    };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    document.head.appendChild(s);
  });
  return apiPromise;
}

/**
 * Wraps a YouTube player so it behaves like an <audio> element
 * (currentTime, paused, play/pause, timeupdate/play/pause/seeked events).
 */
export class YouTubeMedia extends EventTarget {
  player: any = null;
  private pending: Array<(p: any) => void> = [];
  private poll = 0;
  private _paused = true;
  private _ended = false;
  private _volume = 1;
  private _muted = false;

  attach(player: any) {
    this.player = player;
    player.setVolume(this._volume * 100);
    if (this._muted) player.mute();
    this.pending.forEach((fn) => fn(player));
    this.pending = [];
    this.dispatchEvent(new Event("loadedmetadata"));
  }
  private run(fn: (p: any) => void) {
    if (this.player) fn(this.player);
    else this.pending.push(fn);
  }
  onState(state: number) {
    // 1 playing, 2 paused, 0 ended
    if (state === 1 && this._paused) {
      this._paused = false;
      this._ended = false;
      this.dispatchEvent(new Event("play"));
      this.dispatchEvent(new Event("playing"));
      clearInterval(this.poll);
      this.poll = window.setInterval(() => this.dispatchEvent(new Event("timeupdate")), 100);
    } else if ((state === 2 || state === 0) && !this._paused) {
      this._paused = true;
      clearInterval(this.poll);
      this.dispatchEvent(new Event("pause"));
      if (state === 0) {
        this._ended = true;
        this.dispatchEvent(new Event("ended"));
      }
    }
  }
  get currentTime(): number {
    return this.player?.getCurrentTime?.() ?? 0;
  }
  set currentTime(t: number) {
    this.run((p) => {
      p.seekTo(t, true);
      setTimeout(() => {
        this.dispatchEvent(new Event("seeked"));
        this.dispatchEvent(new Event("timeupdate"));
      }, 50);
    });
  }
  get duration(): number {
    return this.player?.getDuration?.() || NaN;
  }
  get paused() {
    return this._paused;
  }
  get ended() {
    return this._ended;
  }
  get volume() {
    return this._volume;
  }
  set volume(v: number) {
    this._volume = v;
    this.run((p) => p.setVolume(Math.round(v * 100)));
  }
  get muted() {
    return this._muted;
  }
  set muted(m: boolean) {
    this._muted = m;
    this.run((p) => (m ? p.mute() : p.unMute()));
  }
  play() {
    this.run((p) => p.playVideo());
    return Promise.resolve();
  }
  pause() {
    this.run((p) => p.pauseVideo());
  }
  destroy() {
    clearInterval(this.poll);
    this.player?.destroy?.();
    this.player = null;
  }
}

interface Props {
  videoId: string;
  mediaRef: MutableRefObject<HTMLAudioElement | null>;
  className?: string;
}

export function YouTubeAudio({ videoId, mediaRef, className }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const mediaObj = useRef<YouTubeMedia | null>(null);
  if (!mediaObj.current) mediaObj.current = new YouTubeMedia();

  // Expose before parent effects run so their listeners attach to us.
  useLayoutEffect(() => {
    mediaRef.current = mediaObj.current as unknown as HTMLAudioElement;
    return () => {
      if (mediaRef.current === (mediaObj.current as unknown)) mediaRef.current = null;
    };
  }, [mediaRef]);

  useEffect(() => {
    let cancelled = false;
    const media = mediaObj.current!;
    const el = document.createElement("div");
    hostRef.current?.appendChild(el);
    loadYouTubeApi().then((YT) => {
      if (cancelled) return;
      new YT.Player(el, {
        videoId,
        width: "100%",
        height: "100%",
        playerVars: { playsinline: 1, rel: 0, modestbranding: 1 },
        events: {
          onReady: (e: any) => media.attach(e.target),
          onStateChange: (e: any) => media.onState(e.data),
        },
      });
    });
    return () => {
      cancelled = true;
      media.destroy();
      mediaObj.current = new YouTubeMedia();
      mediaRef.current = mediaObj.current as unknown as HTMLAudioElement;
      if (hostRef.current) hostRef.current.innerHTML = "";
    };
  }, [videoId, mediaRef]);

  return <div ref={hostRef} className={className} />;
}
