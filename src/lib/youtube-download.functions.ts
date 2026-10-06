import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const APIFY = "https://api.apify.com/v2";
const ACTOR = "lurkapi~youtube-to-mp3-audio-downloader";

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
        videoUrls: [videoUrl],
        audioFormat: "mp3",
        maxVideosPerUrl: 1,
      }),
    });
    const run = (await startRes.json()) as ApifyRun;
    const runId = run.data.id;

    let status = run.data.status;
    let datasetId = run.data.defaultDatasetId;
    for (let i = 0; i < 48 && status !== "SUCCEEDED"; i++) {
      if (["FAILED", "ABORTED", "TIMED-OUT"].includes(status)) {
        throw new Error("The song download failed. Try again or upload the audio file instead.");
      }
      await sleep(4000);
      const poll = await apifyFetch(`/actor-runs/${runId}`);
      const polled = (await poll.json()) as ApifyRun;
      status = polled.data.status;
      datasetId = polled.data.defaultDatasetId;
    }
    if (status !== "SUCCEEDED") {
      throw new Error("The download is taking too long. Try again in a minute.");
    }

    const itemsRes = await apifyFetch(`/datasets/${datasetId}/items?limit=5`);
    const items = (await itemsRes.json()) as Array<{ audioFileUrl?: string; error?: string | null }>;
    const item = items.find((i) => i.audioFileUrl);
    if (!item?.audioFileUrl) {
      console.error("Apify items without audio", JSON.stringify(items).slice(0, 500));
      throw new Error("Couldn't get the audio from that video. Try another one or upload the file.");
    }
    const m = item.audioFileUrl.match(/key-value-stores\/([A-Za-z0-9]+)\/records\/([A-Za-z0-9_.-]+)/);
    if (!m) throw new Error("Couldn't get the audio from that video.");
    // Served through our own proxy so the browser can record/analyse it.
    return { audioUrl: `/api/public/yt-audio?store=${m[1]}&key=${encodeURIComponent(m[2])}` };
  });
