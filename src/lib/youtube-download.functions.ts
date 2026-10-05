import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const APIFY = "https://api.apify.com/v2";
const ACTOR = "streamers~youtube-downloader";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface ApifyRun {
  data: { id: string; status: string; defaultDatasetId: string };
}

async function apifyFetch(path: string, init?: RequestInit) {
  const token = process.env["APIFY_API_TOKEN"];
  if (!token) throw new Error("The song downloader isn't set up yet.");
  const res = await fetch(`${APIFY}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const body = await res.text();
    console.error("Apify request failed", res.status, body);
    if (res.status === 402) throw new Error("The downloader is out of balance on Apify.");
    if (res.status === 401 || res.status === 403) throw new Error("The downloader key was rejected.");
    throw new Error(`Downloader request failed (${res.status})`);
  }
  return res;
}

/** Download a YouTube video's audio via Apify and return a playable MP3 URL. */
export const downloadYouTubeAudio = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ videoId: z.string().trim().min(6).max(20) }).parse(d))
  .handler(async ({ data }) => {
    const videoUrl = `https://www.youtube.com/watch?v=${data.videoId}`;

    const startRes = await apifyFetch(`/acts/${ACTOR}/runs`, {
      method: "POST",
      body: JSON.stringify({
        startUrls: [{ url: videoUrl }],
        downloadVideo: false,
        downloadAudio: true,
        audioFormat: "mp3",
      }),
    });
    const run = (await startRes.json()) as ApifyRun;
    const runId = run.data.id;

    // Poll until the run finishes (max ~4 minutes).
    let status = run.data.status;
    let datasetId = run.data.defaultDatasetId;
    for (let i = 0; i < 48 && status !== "SUCCEEDED"; i++) {
      if (["FAILED", "ABORTED", "TIMED-OUT"].includes(status)) {
        throw new Error("The song download failed. Try again or upload the audio file instead.");
      }
      await sleep(5000);
      const poll = await apifyFetch(`/actor-runs/${runId}`);
      const polled = (await poll.json()) as ApifyRun;
      status = polled.data.status;
      datasetId = polled.data.defaultDatasetId;
    }
    if (status !== "SUCCEEDED") {
      throw new Error("The download is taking too long. Try again in a minute.");
    }

    const itemsRes = await apifyFetch(`/datasets/${datasetId}/items?limit=5`);
    const items = (await itemsRes.json()) as Array<Record<string, unknown>>;

    // The actor returns audio download links under varying keys depending on version.
    const findUrl = (obj: unknown, depth = 0): string | null => {
      if (depth > 4 || obj == null) return null;
      if (typeof obj === "string") {
        return /^https?:\/\//.test(obj) && /\.(mp3|m4a|opus|webm|wav)(\?|#|$)/i.test(obj) ? obj : null;
      }
      if (Array.isArray(obj)) {
        for (const v of obj) {
          const hit = findUrl(v, depth + 1);
          if (hit) return hit;
        }
        return null;
      }
      if (typeof obj === "object") {
        const rec = obj as Record<string, unknown>;
        for (const key of ["audioUrl", "audioDownloadUrl", "downloadUrl", "audio", "url", "link"]) {
          const hit = findUrl(rec[key], depth + 1);
          if (hit) return hit;
        }
        for (const v of Object.values(rec)) {
          const hit = findUrl(v, depth + 1);
          if (hit) return hit;
        }
      }
      return null;
    };

    for (const item of items) {
      const url = findUrl(item);
      if (url) return { audioUrl: url };
    }
    throw new Error("Couldn't get the audio from that video. Try another one or upload the file.");
  });
