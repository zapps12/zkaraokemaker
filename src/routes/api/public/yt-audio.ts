import { createFileRoute } from "@tanstack/react-router";

// Streams a downloaded song from the downloader's private storage (token stays server-side).
export const Route = createFileRoute("/api/public/yt-audio")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const store = url.searchParams.get("store") ?? "";
        const key = url.searchParams.get("key") ?? "";
        if (!/^[A-Za-z0-9]{5,40}$/.test(store) || !/^audio-[A-Za-z0-9_-]{6,20}\.mp3$/.test(key)) {
          return new Response("Bad request", { status: 400 });
        }
        const token = process.env["APIFY_API_TOKEN"];
        if (!token) return new Response("Not configured", { status: 500 });
        const res = await fetch(
          `https://api.apify.com/v2/key-value-stores/${store}/records/${encodeURIComponent(key)}`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        if (!res.ok || !res.body) return new Response("Not found", { status: 404 });
        return new Response(res.body, {
          headers: {
            "Content-Type": "audio/mpeg",
            "Cache-Control": "private, max-age=3600",
            ...(res.headers.get("content-length")
              ? { "Content-Length": res.headers.get("content-length")! }
              : {}),
          },
        });
      },
    },
  },
});
