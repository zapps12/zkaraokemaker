import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Search, ArrowLeft, Play } from "lucide-react";
import { toast } from "sonner";
import { Logo } from "@/components/Logo";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { searchYouTubeSongs, type YouTubeSong } from "@/lib/youtube.functions";

export const Route = createFileRoute("/catalog")({
  head: () => ({
    meta: [
      { title: "Song Catalog — ZKARAOKE Maker" },
      { name: "description", content: "Search any song on YouTube and turn it into a karaoke video." },
      { property: "og:title", content: "Song Catalog — ZKARAOKE Maker" },
      { property: "og:description", content: "Search any song and start making karaoke in seconds." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CatalogPage,
});

function CatalogPage() {
  const navigate = useNavigate();
  const search = useServerFn(searchYouTubeSongs);
  const [q, setQ] = useState("");
  const [items, setItems] = useState<YouTubeSong[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);

  const run = async (more = false) => {
    if (!q.trim()) return;
    setLoading(true);
    try {
      const res = await search({ data: { q, pageToken: more ? (next ?? undefined) : undefined } });
      setItems((prev) => (more ? [...prev, ...res.items] : res.items));
      setNext(res.nextPageToken);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Search failed");
    } finally {
      setLoading(false);
    }
  };

  const use = (s: YouTubeSong) => {
    const params = new URLSearchParams({ yt: s.id, title: s.title, artist: s.artist });
    window.location.href = `/?${params.toString()}`;
  };

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 border-b border-border/50 bg-background/60 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-3">
          <Link to="/"><Logo className="h-8 md:h-10" /></Link>
          <Button variant="outline" size="sm" className="gap-2" onClick={() => navigate({ to: "/" })}>
            <ArrowLeft className="size-4" /> Back to editor
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8">
        <h1 className="text-3xl font-extrabold tracking-tight md:text-4xl">
          Song <span className="text-gradient-brand">catalog</span>
        </h1>
        <p className="mt-2 text-muted-foreground">Search any song, pick it, and it becomes your karaoke track.</p>

        <form
          className="mt-6 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run();
          }}
        >
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Song or artist…" />
          <Button type="submit" disabled={loading} className="gap-2">
            {loading ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />} Search
          </Button>
        </form>

        {preview && (
          <div className="mt-6 aspect-video w-full max-w-2xl overflow-hidden rounded-xl border border-border">
            <iframe
              title="Preview"
              className="h-full w-full"
              src={`https://www.youtube.com/embed/${preview}?autoplay=1`}
              allow="autoplay; encrypted-media"
              allowFullScreen
            />
          </div>
        )}

        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((s) => (
            <li key={s.id} className="overflow-hidden rounded-xl border border-border bg-card/50">
              <button className="relative block w-full" onClick={() => setPreview(s.id)}>
                <img src={s.thumbnail} alt="" className="aspect-video w-full object-cover" loading="lazy" />
                <span className="absolute inset-0 flex items-center justify-center bg-background/0 opacity-0 transition hover:bg-background/40 hover:opacity-100">
                  <Play className="size-10 text-foreground" />
                </span>
              </button>
              <div className="space-y-2 p-3">
                <p className="truncate font-semibold">{s.title}</p>
                <p className="truncate text-xs text-muted-foreground">{s.artist}</p>
                <Button size="sm" className="w-full" onClick={() => use(s)}>
                  Make karaoke
                </Button>
              </div>
            </li>
          ))}
        </ul>

        {next && items.length > 0 && (
          <div className="mt-6 flex justify-center">
            <Button variant="outline" disabled={loading} onClick={() => void run(true)}>
              {loading ? <Loader2 className="size-4 animate-spin" /> : "Load more"}
            </Button>
          </div>
        )}
      </main>
    </div>
  );
}
