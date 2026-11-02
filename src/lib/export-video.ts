import type { KaraokeProject } from "./karaoke-types";
import { getPrimaryAudioSource, type StemKey } from "./audio-source";
import { lineProgress } from "./word-timing";
import logoAsset from "@/assets/zkaraoke-logo-new.png.asset.json";

export interface ExportOptions {
  width?: number;
  height?: number;
  fps?: number;
  onProgress?: (pct: number) => void;
}

const WIDTH = 1280;
const HEIGHT = 720;

async function loadAudio(url: string): Promise<HTMLAudioElement> {
  const a = new Audio();
  a.src = url;
  if (!url.startsWith("blob:") && !url.startsWith("data:")) a.crossOrigin = "anonymous";
  a.preload = "auto";
  (a as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
  await new Promise<void>((res, rej) => {
    a.onloadedmetadata = () => res();
    a.onerror = () => rej(new Error("Couldn't load the song for export. Try re-uploading the audio file."));
    a.load();
    setTimeout(() => res(), 8000);
  });
  return a;
}

async function loadImage(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = url;
  await new Promise<void>((res, rej) => {
    img.onload = () => res();
    img.onerror = () => rej(new Error("image load failed"));
    setTimeout(() => rej(new Error("image timeout")), 8000);
  });
  return img;
}

async function loadVideo(url: string): Promise<HTMLVideoElement> {
  const v = document.createElement("video");
  v.src = url;
  v.crossOrigin = "anonymous";
  v.muted = true;
  v.loop = true;
  v.playsInline = true;
  await new Promise<void>((res, rej) => {
    v.onloadedmetadata = () => res();
    v.onerror = () => rej(new Error("video load failed"));
    v.load();
    setTimeout(() => rej(new Error("video timeout")), 8000);
  });
  return v;
}

function drawCover(ctx: CanvasRenderingContext2D, src: CanvasImageSource, sw: number, sh: number) {
  const scale = Math.max(WIDTH / sw, HEIGHT / sh);
  const w = sw * scale;
  const h = sh * scale;
  ctx.drawImage(src, (WIDTH - w) / 2, (HEIGHT - h) / 2, w, h);
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    const test = current ? current + " " + w : w;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = w;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function pickMime(): { mime: string; ext: string } {
  const candidates: Array<{ mime: string; ext: string }> = [
    { mime: "video/mp4;codecs=avc1.42E01E,mp4a.40.2", ext: "mp4" },
    { mime: "video/mp4", ext: "mp4" },
    { mime: "video/webm;codecs=vp9,opus", ext: "webm" },
    { mime: "video/webm;codecs=vp8,opus", ext: "webm" },
    { mime: "video/webm", ext: "webm" },
  ];
  for (const c of candidates) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(c.mime)) return c;
  }
  return { mime: "", ext: "webm" };
}

function makeRenderer(
  ctx: CanvasRenderingContext2D,
  project: KaraokeProject,
  logoImage: HTMLImageElement | null,
  bgImage: HTMLImageElement | null,
  bgVideo: HTMLVideoElement | null,
  duration: number,
) {
  return (t: number) => {

    // Background
    ctx.fillStyle = project.background.color || "#000";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    if (bgImage) drawCover(ctx, bgImage, bgImage.naturalWidth, bgImage.naturalHeight);
    if (bgVideo && bgVideo.readyState >= 2) {
      drawCover(ctx, bgVideo, bgVideo.videoWidth, bgVideo.videoHeight);
    }

    // Dark overlay
    ctx.fillStyle = "rgba(0,0,0,0.4)";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // Active line
    let activeIdx = -1;
    project.lines.forEach((l, i) => {
      if (l.time !== null && l.time <= t) activeIdx = i;
    });

    const style = project.style;
    const baseSize = Math.round((style.fontSize / 48) * 64);
    const maxW = WIDTH - 160;

    const drawLine = (
      text: string,
      y: number,
      size: number,
      color: string,
      alpha: number,
      progress?: number,
    ) => {
      ctx.font = `bold ${size}px ${style.fontFamily}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = color;
      ctx.globalAlpha = alpha;
      ctx.shadowColor = "rgba(0,0,0,0.8)";
      ctx.shadowBlur = 20;
      ctx.shadowOffsetY = 4;
      const lines = wrapText(ctx, text, maxW);
      const lineH = size * 1.15;
      let yy = y - ((lines.length - 1) * lineH) / 2;
      for (const ln of lines) {
        if (progress === undefined) {
          ctx.fillText(ln, WIDTH / 2, yy);
        } else {
          const lineWidth = ctx.measureText(ln).width;
          const left = WIDTH / 2 - lineWidth / 2;
          ctx.fillStyle = style.inactiveColor;
          ctx.fillText(ln, WIDTH / 2, yy);
          ctx.save();
          ctx.beginPath();
          ctx.rect(left, yy - lineH / 2, lineWidth * progress, lineH);
          ctx.clip();
          ctx.fillStyle = style.activeColor;
          ctx.fillText(ln, WIDTH / 2, yy);
          ctx.restore();
        }
        yy += lineH;
      }
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
    };

    const activeBreak = project.instrumentalBreaks?.find(
      (item) => t >= item.start && (item.end === null || t < item.end),
    );
    const prev = project.lines[activeIdx - 1];
    const curr = project.lines[activeIdx];
    const next = project.lines[activeIdx + 1];

    if (activeBreak) {
      const progress = Math.min(
        1,
        Math.max(0, (t - activeBreak.start) / Math.max(0.1, (activeBreak.end ?? duration) - activeBreak.start)),
      );
      drawLine("Instrumental", HEIGHT / 2, baseSize, style.activeColor, 1, progress);
    } else if (prev) {
      drawLine(
        prev.text,
        HEIGHT / 2 - baseSize * 1.4,
        Math.round(baseSize * 0.7),
        style.inactiveColor,
        0.5,
      );
    }
    if (!activeBreak && curr) {
      const nextTimedLine = project.lines
        .slice(activeIdx + 1)
        .find((line) => line.time !== null);
      const end = nextTimedLine?.time ?? duration;
      const progress = lineProgress(curr, t, end, style.highlightMode === "word");
      drawLine(curr.text, HEIGHT / 2, baseSize, style.activeColor, 1, progress);
    }
    else if (!activeBreak && project.lines.length === 0) drawLine("", HEIGHT / 2, baseSize, style.activeColor, 1);
    if (!activeBreak && next) {
      drawLine(
        next.text,
        HEIGHT / 2 + baseSize * 1.4,
        Math.round(baseSize * 0.7),
        style.inactiveColor,
        0.5,
      );
    }


    // ZKARAOKE watermark
    if (logoImage) {
    const logoWidth = 230;
    const logoHeight = logoWidth * (logoImage.naturalHeight / logoImage.naturalWidth);
    ctx.globalAlpha = 0.92;
    ctx.drawImage(logoImage, WIDTH - logoWidth - 24, 18, logoWidth, logoHeight);
    ctx.globalAlpha = 1;
    }

    // Song info
    if (project.songName || project.artist) {
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      ctx.font = `600 22px ${style.fontFamily}`;
      ctx.fillText(project.songName, 32, HEIGHT - 48);
      ctx.font = `400 18px ${style.fontFamily}`;
      ctx.fillStyle = "rgba(255,255,255,0.7)";
      ctx.fillText(project.artist, 32, HEIGHT - 24);
    }

  };
}

export async function exportKaraokeVideoRealtime(project: KaraokeProject, opts: ExportOptions = {}) {
  const primarySource = getPrimaryAudioSource(project);
  if (!primarySource) throw new Error("Upload an audio file or stems first");
  if (primarySource.kind === "youtube")
    throw new Error("YouTube songs can't be recorded into a video — upload the audio file to export MP4");

  // Create + resume the audio engine right away, while the click still counts (needed on iPhone/Safari).
  const AC: typeof AudioContext =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const audioCtx = new AC();
  void audioCtx.resume().catch(() => {});
  if (typeof MediaRecorder === "undefined")
    throw new Error("This browser can't record videos. Try Chrome or update your device.");

  const fps = opts.fps ?? 30;
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d")!;
  const logoImage = await loadImage(logoAsset.url).catch(() => null);

  // Load background asset
  let bgImage: HTMLImageElement | null = null;
  let bgVideo: HTMLVideoElement | null = null;
  if (project.background.type === "image" && project.background.url) {
    bgImage = await loadImage(project.background.url).catch(() => null);
  } else if (project.background.type === "video" && project.background.url) {
    bgVideo = await loadVideo(project.background.url).catch(() => null);
  }

  // Audio setup with WebAudio mixing
  const dest = audioCtx.createMediaStreamDestination();

  const main = await loadAudio(primarySource.url);
  const duration = Number.isFinite(main.duration) && main.duration > 0 ? main.duration : 1;
  const mainSrc = audioCtx.createMediaElementSource(main);
  if (primarySource.kind === "stem") {
    const gain = audioCtx.createGain();
    gain.gain.value = primarySource.stem.enabled ? primarySource.stem.volume : 0;
    mainSrc.connect(gain);
    gain.connect(dest);
    gain.connect(audioCtx.destination);
  } else {
    mainSrc.connect(dest);
    mainSrc.connect(audioCtx.destination);
  }

  const stemNodes: HTMLAudioElement[] = [];
  const primaryStemKey: StemKey | null = primarySource.kind === "stem" ? primarySource.key : null;
  for (const key of ["vocals", "backing", "instruments"] as const) {
    const stem = project.stems[key];
    if (stem && key !== primaryStemKey) {
      const el = await loadAudio(stem.url);
      const src = audioCtx.createMediaElementSource(el);
      const gain = audioCtx.createGain();
      gain.gain.value = stem.enabled ? stem.volume : 0;
      src.connect(gain);
      gain.connect(dest);
      gain.connect(audioCtx.destination);
      stemNodes.push(el);
    }
  }

  // Combined stream
  const videoStream = canvas.captureStream(fps);
  const stream = new MediaStream([
    ...videoStream.getVideoTracks(),
    ...dest.stream.getAudioTracks(),
  ]);

  const { mime, ext } = pickMime();
  const recorder = new MediaRecorder(
    stream,
    mime ? { mimeType: mime, videoBitsPerSecond: 5_000_000 } : undefined,
  );
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data);

  const done = new Promise<Blob>((resolve) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mime || "video/webm" }));
  });

  const draw = makeRenderer(ctx, project, logoImage, bgImage, bgVideo, duration);
  let running = true;
  const renderFrame = () => {
    if (!running) return;
    const t = main.currentTime;
    draw(t);
    opts.onProgress?.(Math.min(1, t / duration));
  };

  const interval = window.setInterval(renderFrame, 1000 / fps);

  // Start playback
  main.currentTime = 0;
  stemNodes.forEach((s) => (s.currentTime = 0));
  if (bgVideo) {
    bgVideo.currentTime = 0;
    bgVideo.play().catch(() => {});
  }
  if (audioCtx.state === "suspended") await audioCtx.resume();

  recorder.start(250);
  await main.play();
  stemNodes.forEach((s) => s.play().catch(() => {}));

  await new Promise<void>((resolve) => {
    const onEnd = () => {
      main.removeEventListener("ended", onEnd);
      resolve();
    };
    main.addEventListener("ended", onEnd);
  });

  running = false;
  window.clearInterval(interval);
  recorder.stop();
  stemNodes.forEach((s) => s.pause());
  if (bgVideo) bgVideo.pause();

  const blob = await done;
  await audioCtx.close().catch(() => {});

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${project.songName || "karaoke"}.${ext}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  return { ext, size: blob.size };
}
