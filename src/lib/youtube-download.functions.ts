import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const YTDOWN_BASE = "https://ytdown-pbrn.onrender.com";

/** Download a YouTube video's audio via the ytdown service and return a playable MP3 URL. */
export const downloadYouTubeAudio = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ videoId: z.string().trim().min(6).max(20) }).parse(d))
  .handler(async ({ data }) => {
    const videoUrl = `https://www.youtube.com/watch?v=${data.videoId}`;
    const downloadUrl = `${YTDOWN_BASE}/download?url=${encodeURIComponent(videoUrl)}`;

    // Quick probe so we can surface a friendly error before the browser tries to fetch it.
    const probe = await fetch(downloadUrl, { method: "GET", headers: { Range: "bytes=0-0" } });
    if (!probe.ok && probe.status !== 206) {
      let detail = "";
      try {
        const body = await probe.json();
        detail = body?.detail ? String(body.detail) : "";
      } catch {
        /* ignore */
      }
      console.error("ytdown download failed", probe.status, detail);
      throw new Error(
        detail
          ? `The song download failed: ${detail}`
          : "The song download failed. Try again or upload the audio file instead.",
      );
    }

    // The browser fetches this URL directly (CORS is open on the ytdown service)
    // and converts it to a blob so it can be recorded/analysed.
    return { audioUrl: downloadUrl };
  });
