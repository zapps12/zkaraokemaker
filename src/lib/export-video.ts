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

  // Decoded buffers play reliably into the recorder on Safari (media elements record silent there).
  const tracks: Array<{ buf: AudioBuffer; gain: number }> = [];
  const mainBuf = await decodeBuffer(primarySource.url, audioCtx);
  tracks.push({ buf: mainBuf, gain: primarySource.kind === "stem" ? (primarySource.stem.enabled ? primarySource.stem.volume : 0) : 1 });
  const primaryStemKey: StemKey | null = primarySource.kind === "stem" ? primarySource.key : null;
  for (const key of ["vocals", "backing", "instruments"] as const) {
    const stem = project.stems[key];
    if (stem && key !== primaryStemKey) {
      const b = await decodeBuffer(stem.url, audioCtx).catch(() => null);
      if (b) tracks.push({ buf: b, gain: stem.enabled ? stem.volume : 0 });
    }
  }
  const duration = mainBuf.duration || 1;
  const sources = tracks.map((tr) => {
    const n = audioCtx.createBufferSource();
    n.buffer = tr.buf;
    const g = audioCtx.createGain();
    g.gain.value = tr.gain;
    n.connect(g);
    g.connect(dest);
    g.connect(audioCtx.destination);
    return n;
  });
  let startAt = 0;
  const main = { get currentTime() { return startAt ? Math.max(0, audioCtx.currentTime - startAt) : 0; } };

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
  if (bgVideo) {
    bgVideo.currentTime = 0;
    bgVideo.play().catch(() => {});
  }
  if (audioCtx.state === "suspended") await audioCtx.resume();
  recorder.start(250);
  startAt = audioCtx.currentTime + 0.1;
  sources.forEach((n) => n.start(startAt));
  await new Promise<void>((resolve) => {
    sources[0].onended = () => resolve();
  });

  running = false;
  window.clearInterval(interval);
  recorder.stop();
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

// ---------- Fast export: builds the MP4 directly, far quicker than real time ----------

async function decodeBuffer(url: string, ctx: BaseAudioContext): Promise<AudioBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error("Couldn't load the song for export.");
  return ctx.decodeAudioData(await res.arrayBuffer());
}

function waitSeek(v: HTMLVideoElement, time: number) {
  return new Promise<void>((res) => {
    const done = () => { v.removeEventListener("seeked", done); res(); };
    v.addEventListener("seeked", done);
    v.currentTime = time;
    setTimeout(done, 400);
  });
}

async function fastSupported() {
  if (typeof VideoEncoder === "undefined" || typeof AudioEncoder === "undefined") return false;
  try {
    const v = await VideoEncoder.isConfigSupported({ codec: "avc1.42001f", width: WIDTH, height: HEIGHT, bitrate: 4_000_000, framerate: 30 });
    const a = await AudioEncoder.isConfigSupported({ codec: "mp4a.40.2", sampleRate: 48000, numberOfChannels: 2, bitrate: 128000 });
    return Boolean(v.supported && a.supported);
  } catch { return false; }
}

async function exportFast(project: KaraokeProject, opts: ExportOptions) {
  const { Muxer, ArrayBufferTarget } = await import("mp4-muxer");
  const primary = getPrimaryAudioSource(project)!;
  const fps = opts.fps ?? 30;
  const SR = 48000;

  // Mix audio offline
  const tmp = new OfflineAudioContext(2, SR, SR);
  const sources: Array<{ buf: AudioBuffer; gain: number }> = [];
  const mainBuf = await decodeBuffer(primary.url, tmp);
  sources.push({ buf: mainBuf, gain: primary.kind === "stem" ? (primary.stem.enabled ? primary.stem.volume : 0) : 1 });
  for (const key of ["vocals", "backing", "instruments"] as const) {
    const stem = project.stems[key];
    if (stem && !(primary.kind === "stem" && primary.key === key)) {
      const b = await decodeBuffer(stem.url, tmp).catch(() => null);
      if (b) sources.push({ buf: b, gain: stem.enabled ? stem.volume : 0 });
    }
  }
  const duration = mainBuf.duration;
  const off = new OfflineAudioContext(2, Math.ceil(duration * SR), SR);
  for (const s of sources) {
    const n = off.createBufferSource();
    n.buffer = s.buf;
    const g = off.createGain();
    g.gain.value = s.gain;
    n.connect(g).connect(off.destination);
    n.start(0);
  }
  const mixed = await off.startRendering();
  opts.onProgress?.(0.05);

  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d")!;
  const logoImage = await loadImage(logoAsset.url).catch(() => null);
  let bgImage: HTMLImageElement | null = null;
  let bgVideo: HTMLVideoElement | null = null;
  if (project.background.type === "image" && project.background.url)
    bgImage = await loadImage(project.background.url).catch(() => null);
  else if (project.background.type === "video" && project.background.url)
    bgVideo = await loadVideo(project.background.url).catch(() => null);
  const draw = makeRenderer(ctx, project, logoImage, bgImage, bgVideo, duration);

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: "avc", width: WIDTH, height: HEIGHT, frameRate: fps },
    audio: { codec: "aac", numberOfChannels: 2, sampleRate: SR },
    fastStart: "in-memory",
  });
  let failure: Error | null = null;
  let audioChunks = 0;
  let hasAudioConfig = false;
  const venc = new VideoEncoder({
    output: (c, m) => muxer.addVideoChunk(c, m),
    error: (e) => { failure = e as Error; },
  });
  venc.configure({ codec: "avc1.42001f", width: WIDTH, height: HEIGHT, bitrate: 4_000_000, framerate: fps });
  const aenc = new AudioEncoder({
    output: (c, m) => {
      audioChunks++;
      if (m?.decoderConfig?.description) hasAudioConfig = true;
      muxer.addAudioChunk(c, m);
    },
    error: (e) => { failure = e as Error; },
  });
  aenc.configure({ codec: "mp4a.40.2", sampleRate: SR, numberOfChannels: 2, bitrate: 128000 });

  // Audio
  const L = mixed.getChannelData(0);
  const R = mixed.getChannelData(1);
  const step = SR; // 1s blocks
  for (let i = 0; i < mixed.length; i += step) {
    const n = Math.min(step, mixed.length - i);
    const planar = new Float32Array(n * 2);
    planar.set(L.subarray(i, i + n), 0);
    planar.set(R.subarray(i, i + n), n);
    const ad = new AudioData({ format: "f32-planar", sampleRate: SR, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((i / SR) * 1e6), data: planar });
    aenc.encode(ad);
    ad.close();
  }

  // Video
  const total = Math.ceil(duration * fps);
  const bgDur = bgVideo && Number.isFinite(bgVideo.duration) && bgVideo.duration > 0 ? bgVideo.duration : 0;
  for (let i = 0; i < total; i++) {
    if (failure) throw failure;
    const t = i / fps;
    if (bgVideo && bgDur) await waitSeek(bgVideo, t % bgDur);
    draw(t);
    const frame = new VideoFrame(canvas, { timestamp: Math.round(t * 1e6), duration: Math.round(1e6 / fps) });
    venc.encode(frame, { keyFrame: i % (fps * 2) === 0 });
    frame.close();
    if (venc.encodeQueueSize > 8) {
      await new Promise<void>((r) => {
        const check = () => (venc.encodeQueueSize > 4 ? setTimeout(check, 5) : r());
        check();
      });
    }
    if (i % 15 === 0) {
      opts.onProgress?.(0.05 + 0.95 * (i / total));
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  await venc.flush();
  await aenc.flush();
  if (failure) throw failure;
  // Some browsers encode audio without the setup info players need, giving silent MP4s.
  if (audioChunks === 0 || !hasAudioConfig) throw new Error("Audio track missing from fast export");
  muxer.finalize();
  const blob = new Blob([muxer.target.buffer], { type: "video/mp4" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${project.songName || "karaoke"}.mp4`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return { ext: "mp4", size: blob.size, fast: true };
}

// ---------- Safe export: picture first, then the song is stitched in with FFmpeg ----------
// Safari/iPhone record silent audio through MediaRecorder and can't encode AAC with WebCodecs,
// so we mix the song ourselves and let FFmpeg attach it. The sound is guaranteed this way.

function isSafariLike() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (/Safari/i.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|Android|Edg/i.test(ua));
}

async function mixSong(project: KaraokeProject, SR: number): Promise<AudioBuffer> {
  const primary = getPrimaryAudioSource(project)!;
  const tmp = new OfflineAudioContext(2, SR, SR);
  const parts: Array<{ buf: AudioBuffer; gain: number }> = [];
  const mainBuf = await decodeBuffer(primary.url, tmp);
  parts.push({ buf: mainBuf, gain: primary.kind === "stem" ? (primary.stem.enabled ? primary.stem.volume : 0) : 1 });
  for (const key of ["vocals", "backing", "instruments"] as const) {
    const stem = project.stems[key];
    if (stem && !(primary.kind === "stem" && primary.key === key)) {
      const b = await decodeBuffer(stem.url, tmp).catch(() => null);
      if (b) parts.push({ buf: b, gain: stem.enabled ? stem.volume : 0 });
    }
  }
  const off = new OfflineAudioContext(2, Math.max(1, Math.ceil(mainBuf.duration * SR)), SR);
  for (const s of parts) {
    const n = off.createBufferSource();
    n.buffer = s.buf;
    const g = off.createGain();
    g.gain.value = s.gain;
    n.connect(g).connect(off.destination);
    n.start(0);
  }
  return off.startRendering();
}

function toWav(buf: AudioBuffer): Uint8Array {
  const ch = 2;
  const len = buf.length;
  const L = buf.getChannelData(0);
  const R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L;
  const out = new ArrayBuffer(44 + len * ch * 2);
  const v = new DataView(out);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, "RIFF"); v.setUint32(4, 36 + len * ch * 2, true); w(8, "WAVE");
  w(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true);
  v.setUint32(24, buf.sampleRate, true); v.setUint32(28, buf.sampleRate * ch * 2, true);
  v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true);
  w(36, "data"); v.setUint32(40, len * ch * 2, true);
  let o = 44;
  for (let i = 0; i < len; i++) {
    const l = Math.max(-1, Math.min(1, L[i]));
    const r = Math.max(-1, Math.min(1, R[i]));
    v.setInt16(o, l < 0 ? l * 0x8000 : l * 0x7fff, true);
    v.setInt16(o + 2, r < 0 ? r * 0x8000 : r * 0x7fff, true);
    o += 4;
  }
  return new Uint8Array(out);
}

async function setupScene(project: KaraokeProject, duration: number) {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d")!;
  const logoImage = await loadImage(logoAsset.url).catch(() => null);
  let bgImage: HTMLImageElement | null = null;
  let bgVideo: HTMLVideoElement | null = null;
  if (project.background.type === "image" && project.background.url)
    bgImage = await loadImage(project.background.url).catch(() => null);
  else if (project.background.type === "video" && project.background.url)
    bgVideo = await loadVideo(project.background.url).catch(() => null);
  return { canvas, bgVideo, draw: makeRenderer(ctx, project, logoImage, bgImage, bgVideo, duration) };
}

// Silent picture track, rendered faster than real time with WebCodecs.
async function renderPictureFast(project: KaraokeProject, duration: number, fps: number, onP: (p: number) => void) {
  const { Muxer, ArrayBufferTarget } = await import("mp4-muxer");
  const { canvas, bgVideo, draw } = await setupScene(project, duration);
  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: "avc", width: WIDTH, height: HEIGHT, frameRate: fps },
    fastStart: "in-memory",
  });
  let failure: Error | null = null;
  const venc = new VideoEncoder({
    output: (c, m) => muxer.addVideoChunk(c, m),
    error: (e) => { failure = e as Error; },
  });
  venc.configure({ codec: "avc1.42001f", width: WIDTH, height: HEIGHT, bitrate: 3_000_000, framerate: fps });
  const total = Math.ceil(duration * fps);
  const bgDur = bgVideo && Number.isFinite(bgVideo.duration) && bgVideo.duration > 0 ? bgVideo.duration : 0;
  for (let i = 0; i < total; i++) {
    if (failure) throw failure;
    const t = i / fps;
    if (bgVideo && bgDur) await waitSeek(bgVideo, t % bgDur);
    draw(t);
    const frame = new VideoFrame(canvas, { timestamp: Math.round(t * 1e6), duration: Math.round(1e6 / fps) });
    venc.encode(frame, { keyFrame: i % (fps * 2) === 0 });
    frame.close();
    if (venc.encodeQueueSize > 8) {
      await new Promise<void>((r) => {
        const check = () => (venc.encodeQueueSize > 4 ? setTimeout(check, 5) : r());
        check();
      });
    }
    if (i % 15 === 0) {
      onP(i / total);
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  await venc.flush();
  if (failure) throw failure;
  muxer.finalize();
  return { data: new Uint8Array(muxer.target.buffer), ext: "mp4" as const };
}

// Silent picture track recorded in real time (for browsers without WebCodecs).
async function renderPictureRealtime(project: KaraokeProject, duration: number, fps: number, onP: (p: number) => void) {
  if (typeof MediaRecorder === "undefined") throw new Error("This browser can't record videos. Try Chrome or update your device.");
  const { canvas, bgVideo, draw } = await setupScene(project, duration);
  const stream = canvas.captureStream(fps);
  const candidates = ["video/mp4;codecs=avc1.42E01E", "video/mp4", "video/webm;codecs=vp8", "video/webm"];
  const mime = candidates.find((m) => MediaRecorder.isTypeSupported(m)) || "";
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 3_000_000 } : undefined);
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data);
  const done = new Promise<Blob>((res) => { rec.onstop = () => res(new Blob(chunks, { type: mime || "video/webm" })); });
  if (bgVideo) { bgVideo.currentTime = 0; bgVideo.play().catch(() => {}); }
  rec.start(250);
  const start = performance.now();
  await new Promise<void>((resolve) => {
    const iv = window.setInterval(() => {
      const t = (performance.now() - start) / 1000;
      draw(Math.min(t, duration));
      onP(Math.min(1, t / duration));
      if (t >= duration) { window.clearInterval(iv); resolve(); }
    }, 1000 / fps);
  });
  rec.stop();
  bgVideo?.pause();
  const blob = await done;
  return { data: new Uint8Array(await blob.arrayBuffer()), ext: (mime.includes("mp4") ? "mp4" : "webm") as "mp4" | "webm" };
}

async function exportWithFfmpeg(project: KaraokeProject, opts: ExportOptions) {
  const fps = opts.fps ?? 30;
  const P = (p: number) => opts.onProgress?.(Math.max(0, Math.min(1, p)));

  // Start downloading FFmpeg in the background while we work.
  const ffReady = (async () => {
    const { FFmpeg } = await import("@ffmpeg/ffmpeg");
    const { toBlobURL } = await import("@ffmpeg/util");
    const base = "https://unpkg.com/@ffmpeg/core@0.12.10/dist/esm";
    const ff = new FFmpeg();
    await ff.load({
      coreURL: await toBlobURL(`${base}/ffmpeg-core.js`, "text/javascript"),
      wasmURL: await toBlobURL(`${base}/ffmpeg-core.wasm`, "application/wasm"),
    });
    return ff;
  })();
  ffReady.catch(() => {});

  const song = await mixSong(project, 44100);
  P(0.04);
  const duration = song.duration || 1;
  const wav = toWav(song);

  const canFast =
    typeof VideoEncoder !== "undefined" &&
    (await VideoEncoder.isConfigSupported({ codec: "avc1.42001f", width: WIDTH, height: HEIGHT, bitrate: 3_000_000, framerate: fps })
      .then((r) => Boolean(r.supported)).catch(() => false));
  const onPic = (p: number) => P(0.05 + 0.75 * p);
  let picture: { data: Uint8Array; ext: "mp4" | "webm" };
  try {
    picture = canFast ? await renderPictureFast(project, duration, fps, onPic) : await renderPictureRealtime(project, duration, fps, onPic);
  } catch (e) {
    if (!canFast) throw e;
    console.error("Fast picture render failed, recording in real time", e);
    picture = await renderPictureRealtime(project, duration, fps, onPic);
  }
  P(0.8);

  let ff;
  try {
    ff = await ffReady;
  } catch (e) {
    console.error(e);
    throw new Error("Couldn't load the sound mixer. Check your internet connection and try again.");
  }
  ff.on("progress", ({ progress }) => P(0.82 + 0.17 * Math.max(0, Math.min(1, progress))));
  const vin = `v.${picture.ext}`;
  const out = picture.ext === "mp4" ? "out.mp4" : "out.webm";
  await ff.writeFile(vin, picture.data);
  await ff.writeFile("a.wav", wav);
  const code = await ff.exec([
    "-i", vin, "-i", "a.wav",
    "-map", "0:v:0", "-map", "1:a:0",
    "-c:v", "copy",
    "-c:a", picture.ext === "mp4" ? "aac" : "libopus",
    "-b:a", "160k",
    "-shortest",
    ...(picture.ext === "mp4" ? ["-movflags", "+faststart"] : []),
    out,
  ]);
  if (code !== 0) throw new Error("Couldn't add the song to the video.");
  const result = (await ff.readFile(out)) as Uint8Array;
  ff.terminate();
  const ext = picture.ext;
  const blob = new Blob([new Uint8Array(result)], { type: ext === "mp4" ? "video/mp4" : "video/webm" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${project.songName || "karaoke"}.${ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  P(1);
  return { ext, size: blob.size, fast: canFast };
}

export async function exportKaraokeVideo(project: KaraokeProject, opts: ExportOptions = {}) {
  const primary = getPrimaryAudioSource(project);
  if (!primary) throw new Error("Upload an audio file or stems first");
  if (primary.kind === "youtube")
    throw new Error("YouTube songs can't be recorded into a video — download the audio first");
  if (!isSafariLike() && (await fastSupported())) {
    try {
      return await exportFast(project, opts);
    } catch (e) {
      console.error("Fast export failed, using safe export", e);
    }
  }
  try {
    return await exportWithFfmpeg(project, opts);
  } catch (e) {
    console.error("Safe export failed, falling back to real-time recording", e);
    if (isSafariLike()) throw e instanceof Error ? e : new Error("Export failed");
  }
  return { ...(await exportKaraokeVideoRealtime(project, opts)), fast: false };
}
