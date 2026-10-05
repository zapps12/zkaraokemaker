import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export interface YouTubeSong {
  id: string;
  title: string;
  artist: string;
  rawTitle: string;
  channel: string;
  thumbnail: string;
}

const decode = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");

function splitTitle(raw: string, channel: string) {
  const cleaned = raw
    .replace(/\s*[([](official|lyric|lyrics|audio|video|music video|hd|4k|visualizer)[^)\]]*[)\]]/gi, "")
    .trim();
  const m = cleaned.match(/^(.+?)\s+[-–—|]\s+(.+)$/);
  if (m) return { artist: m[1].trim(), title: m[2].trim() };
  return { artist: channel.replace(/\s*-\s*Topic$/i, "").replace(/VEVO$/i, "").trim(), title: cleaned };
}

export const searchYouTubeSongs = createServerFn({ method: "GET" })
  .inputValidator((d) =>
    z.object({ q: z.string().trim().min(1).max(120), pageToken: z.string().max(200).optional() }).parse(d),
  )
  .handler(async ({ data }) => {
    const key = process.env["GOOGLE_API_KEY"];
    if (!key) throw new Error("YouTube search isn't set up yet.");
    const url = new URL("https://www.googleapis.com/youtube/v3/search");
    url.searchParams.set("part", "snippet");
    url.searchParams.set("type", "video");
    url.searchParams.set("videoCategoryId", "10");
    url.searchParams.set("videoEmbeddable", "true");
    url.searchParams.set("maxResults", "24");
    url.searchParams.set("q", data.q);
    if (data.pageToken) url.searchParams.set("pageToken", data.pageToken);
    url.searchParams.set("key", key);
    // The API key has an HTTP-referrer restriction, so send the site's address.
    const res = await fetch(url, {
      headers: { Referer: "https://zkaraokemaker.lovable.app/" },
    });
    if (!res.ok) {
      const body = await res.text();
      console.error("YouTube search failed", res.status, body);
      if (res.status === 403) throw new Error("YouTube search limit reached or key not allowed. Try again later.");
      throw new Error(`YouTube search failed (${res.status})`);
    }
    const json = (await res.json()) as {
      nextPageToken?: string;
      items: Array<{
        id: { videoId: string };
        snippet: {
          title: string;
          channelTitle: string;
          thumbnails: Record<string, { url: string }>;
        };
      }>;
    };
    const items: YouTubeSong[] = json.items
      .filter((i) => i.id?.videoId)
      .map((i) => {
        const rawTitle = decode(i.snippet.title);
        const channel = decode(i.snippet.channelTitle);
        const { artist, title } = splitTitle(rawTitle, channel);
        const t = i.snippet.thumbnails;
        return {
          id: i.id.videoId,
          rawTitle,
          title,
          artist,
          channel,
          thumbnail: (t.high ?? t.medium ?? t.default)?.url ?? "",
        };
      });
    return { items, nextPageToken: json.nextPageToken ?? null };
  });
