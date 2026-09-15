/** Client-side helpers: decode any audio/video file and cut it into
 *  small 16 kHz mono WAV chunks that can be sent to the alignment model. */

export const TARGET_SAMPLE_RATE = 16000;

export async function decodeToMono(url: string): Promise<{ data: Float32Array; duration: number }> {
  const res = await fetch(url);
  const buf = await res.arrayBuffer();
  const Ctx: typeof AudioContext =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctx();
  const decoded = await ctx.decodeAudioData(buf.slice(0));
  const chans = decoded.numberOfChannels;
  const mono = new Float32Array(decoded.length);
  for (let c = 0; c < chans; c++) {
    const ch = decoded.getChannelData(c);
    for (let i = 0; i < ch.length; i++) mono[i] += ch[i] / chans;
  }
  // Resample (linear) to TARGET_SAMPLE_RATE
  const ratio = decoded.sampleRate / TARGET_SAMPLE_RATE;
  const outLen = Math.floor(mono.length / ratio);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const frac = pos - i0;
    out[i] = (mono[i0] || 0) * (1 - frac) + (mono[i0 + 1] || 0) * frac;
  }
  const duration = decoded.duration;
  await ctx.close().catch(() => undefined);
  return { data: out, duration };
}

export function encodeWavBase64(samples: Float32Array, sampleRate = TARGET_SAMPLE_RATE): string {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, samples.length * 2, true);
  let o = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    o += 2;
  }
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

export function sliceChunk(
  data: Float32Array,
  startSec: number,
  lengthSec: number,
  sampleRate = TARGET_SAMPLE_RATE,
) {
  const start = Math.floor(startSec * sampleRate);
  const end = Math.min(data.length, start + Math.floor(lengthSec * sampleRate));
  return data.subarray(start, end);
}
