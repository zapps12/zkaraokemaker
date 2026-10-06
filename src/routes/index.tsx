import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Logo } from "@/components/Logo";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Upload,
  Music2,
  Download,
  Loader2,
  Cloud,
  FolderOpen,
  LogIn,
  FileText,
  FileUp,
  Search,
} from "lucide-react";
import { downloadLrc, parseLrc } from "@/lib/export-lrc";


import { KaraokePreview } from "@/components/KaraokePreview";
import { LyricsSync } from "@/components/LyricsSync";
import { StemMixer } from "@/components/StemMixer";
import { BackgroundPicker } from "@/components/BackgroundPicker";
import { StylePanel } from "@/components/StylePanel";
import { defaultProject, type KaraokeProject } from "@/lib/karaoke-types";
import { exportKaraokeVideo } from "@/lib/export-video";
import { popLoad, rehydrateProject, sanitizeForSave } from "@/lib/project-storage";
import { uploadMedia } from "@/lib/media-upload";
import { supabase } from "@/integrations/supabase/client";
import { hasPlayableAudio } from "@/lib/audio-source";
import { downloadYouTubeAudio } from "@/lib/youtube-download.functions";
import type { User } from "@supabase/supabase-js";
import { toast } from "sonner";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "ZKARAOKE Maker — Create karaoke videos free" },
      {
        name: "description",
        content:
          "Sync lyrics to any song, customize the background, and mix vocals, backing, and instruments. Free karaoke video maker.",
      },
      { property: "og:title", content: "ZKARAOKE Maker" },
      {
        property: "og:description",
        content:
          "Create custom karaoke videos with synced lyrics, custom backgrounds, and stem mixing.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Home,
});

function Home() {
  const navigate = useNavigate();
  const [project, setProject] = useState<KaraokeProject>(defaultProject());
  const [lyricsText, setLyricsText] = useState("");
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [user, setUser] = useState<User | null>(null);
  const [saving, setSaving] = useState(false);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [fetchingYtAudio, setFetchingYtAudio] = useState(false);

  // Auth subscription
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setUser(data.session?.user ?? null));
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_e, s) => setUser(s?.user ?? null));
    return () => subscription.unsubscribe();
  }, []);

  // Pull the real audio out of a YouTube video so export & auto-sync work
  const fetchYouTubeAudio = async (videoId: string) => {
    if (fetchingYtAudio) return;
    setFetchingYtAudio(true);
    const t = toast.loading("Downloading the song's audio — this can take a minute…");
    try {
      const res = await downloadYouTubeAudio({ data: { videoId } });
      const audioRes = await fetch(res.audioUrl);
      if (!audioRes.ok) throw new Error("Couldn't load the downloaded song. Try again.");
      const blobUrl = URL.createObjectURL(await audioRes.blob());
      setProject((p) => ({ ...p, audioUrl: blobUrl, youtubeId: null }));
      toast.success("Audio downloaded — export and auto-sync now work!", { id: t });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't download the audio", { id: t });
    } finally {
      setFetchingYtAudio(false);
    }
  };

  // Song picked from the YouTube catalog — download its audio right away
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const yt = params.get("yt");
    if (!yt) return;
    setProject((p) => ({
      ...p,
      youtubeId: yt,
      audioUrl: null,
      audioPath: null,
      songName: params.get("title") || p.songName,
      artist: params.get("artist") || p.artist,
    }));
    window.history.replaceState(null, "", "/");
    toast.success("Song loaded from YouTube — paste the lyrics and press Space to sync");
    void fetchYouTubeAudio(yt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load a stashed project (set by /projects page when opening one)
  useEffect(() => {
    const loaded = popLoad();
    if (loaded) {
      setProject(loaded);
      setLyricsText(loaded.lines.map((l) => l.text).join("\n"));
      const params = new URLSearchParams(window.location.search);
      const id = params.get("load");
      if (id) setProjectId(id);
      // Re-mint signed URLs from cloud paths
      rehydrateProject(loaded).then((rehydrated) => {
        setProject(rehydrated);
        const hasCloud =
          rehydrated.audioPath ||
          rehydrated.background.path ||
          rehydrated.stems.vocals?.path ||
          rehydrated.stems.backing?.path ||
          rehydrated.stems.instruments?.path;
        toast.message(
          hasCloud
            ? "Project loaded from cloud"
            : "Project loaded — re-upload your audio and background to continue.",
        );
      });
    }
  }, []);

  const updateLines = (text: string) => {
    setLyricsText(text);
    const lines = text
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((t) => ({ text: t, time: null as number | null }));
    setProject({ ...project, lines });
  };

  const handleSave = async () => {
    if (!user) {
      navigate({ to: "/auth" });
      return;
    }
    setSaving(true);
    try {
      const name = project.songName?.trim() || "Untitled";
      const payload = {
        user_id: user.id,
        name,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        data: sanitizeForSave(project) as any,
      };
      if (projectId) {
        const { error } = await supabase
          .from("karaoke_projects")
          .update({ name, data: payload.data })
          .eq("id", projectId);
        if (error) throw error;
        toast.success("Project updated");
      } else {
        const { data, error } = await supabase
          .from("karaoke_projects")
          .insert(payload)
          .select("id")
          .single();
        if (error) throw error;
        setProjectId(data.id);
        toast.success("Saved to your account");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Save failed";
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const uploadAudio = async (file: File) => {
    const localUrl = URL.createObjectURL(file);
    setProject({ ...project, audioUrl: localUrl, audioPath: null });
    if (!user) return;
    try {
      const { path, url } = await uploadMedia(user.id, file, "audio");
      setProject({ ...project, audioUrl: url, audioPath: path });
      toast.success("Audio uploaded to cloud");
    } catch (e) {
      console.error(e);
      toast.error("Cloud upload failed — using local file only");
    }
  };

  const handleExportLrc = () => {
    const synced = project.lines.filter((l) => l.time !== null);
    if (synced.length === 0) {
      toast.error("Sync at least one lyric line first");
      return;
    }
    downloadLrc(project);
    toast.success(`Exported .lrc with ${synced.length} timestamped lines`);
  };

  const lrcInputRef = useRef<HTMLInputElement>(null);

  const handleImportLrc = async (file: File | undefined) => {
    if (!file) return;
    try {
      const parsed = parseLrc(await file.text());
      if (parsed.lines.length === 0) {
        toast.error("No lyrics found in that .lrc file");
        return;
      }
      setProject({
        ...project,
        songName: project.songName || parsed.songName || "",
        artist: project.artist || parsed.artist || "",
        lines: parsed.lines,
      });
      setLyricsText(parsed.lines.map((l) => l.text).join("\n"));
      const timed = parsed.lines.filter((l) => l.time !== null).length;
      toast.success(`Imported ${parsed.lines.length} lines (${timed} timestamped)`);
    } catch (e) {
      console.error(e);
      toast.error("Couldn't read that .lrc file");
    }
  };


  const handleExport = async () => {

    if (!hasPlayableAudio(project)) {
      toast.error("Upload an audio file or stems first");
      return;
    }
    const unsynced = project.lines.some((l) => l.time === null);
    if (project.lines.length > 0 && unsynced) {
      const ok = confirm("Some lyrics aren't synced yet. Export anyway?");
      if (!ok) return;
    }
    setExporting(true);
    setProgress(0);
    try {
      const { ext } = await exportKaraokeVideo(project, {
        onProgress: (p) => setProgress(p),
      });
      toast.success(`Exported .${ext} video — recording happens in real time.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Export failed";
      toast.error(msg);
    } finally {
      setExporting(false);
      setProgress(0);
    }
  };

  return (
    <div className="min-h-screen">
      <header className="border-b border-border/50 backdrop-blur-md sticky top-0 z-10 bg-background/60">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 gap-2">
          <Link to="/">
            <Logo className="h-8 md:h-10" />
          </Link>
          <div className="flex items-center gap-2">
            {user ? (
              <>
                <Button asChild variant="ghost" size="sm" className="gap-2 hidden sm:inline-flex">
                  <Link to="/projects">
                    <FolderOpen className="size-4" /> My projects
                  </Link>
                </Button>
                <Button
                  onClick={handleSave}
                  disabled={saving}
                  variant="outline"
                  size="sm"
                  className="gap-2"
                >
                  {saving ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Cloud className="size-4" />
                  )}
                  {projectId ? "Update" : "Save"}
                </Button>
              </>
            ) : (
              <Button asChild variant="outline" size="sm" className="gap-2">
                <Link to="/auth">
                  <LogIn className="size-4" /> Sign in
                </Link>
              </Button>
            )}
            <Button asChild variant="outline" size="sm" className="gap-2">
              <Link to="/catalog">
                <Search className="size-4" /> Song catalog
              </Link>
            </Button>
            <input
              ref={lrcInputRef}
              type="file"
              accept=".lrc,.txt,text/plain,application/octet-stream,*/*"
              className="hidden"
              onChange={(e) => {
                void handleImportLrc(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <Button
              onClick={() => lrcInputRef.current?.click()}
              variant="outline"
              size="sm"
              className="gap-2"
            >
              <FileUp className="size-4" /> Import .LRC
            </Button>
            <Button onClick={handleExportLrc} variant="outline" size="sm" className="gap-2">
              <FileText className="size-4" /> .LRC
            </Button>

            <Button
              onClick={handleExport}
              disabled={exporting}
              variant="default"
              size="sm"
              className="gap-2"
            >
              {exporting ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Download className="size-4" />
              )}
              {exporting ? `${Math.round(progress * 100)}%` : "Export MP4"}
            </Button>

          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 md:py-10">
        <div className="mb-8 text-center">
          <h1 className="text-3xl md:text-5xl font-extrabold tracking-tight">
            Make karaoke videos in <span className="text-gradient-brand">minutes</span>
          </h1>
          <p className="mt-3 text-muted-foreground max-w-2xl mx-auto">
            Sync lyrics to your song, pick a custom background, and use either a full audio file or
            stems.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-[1fr_420px]">
          {/* Left: Preview */}
          <div className="space-y-4">
            <KaraokePreview project={project} />
            <div className="rounded-xl border border-border bg-card/50 p-4">
              <h3 className="font-semibold mb-3 flex items-center gap-2">
                <Music2 className="size-4 text-primary" /> Sync lyrics
              </h3>
              <LyricsSync project={project} setProject={setProject} />
            </div>
          </div>

          {/* Right: Controls */}
          <div className="space-y-4">
            <Tabs defaultValue="song" className="rounded-xl border border-border bg-card/50 p-4">
              <TabsList className="grid w-full grid-cols-4">
                <TabsTrigger value="song">Song</TabsTrigger>
                <TabsTrigger value="stems">Stems</TabsTrigger>
                <TabsTrigger value="bg">Background</TabsTrigger>
                <TabsTrigger value="style">Style</TabsTrigger>
              </TabsList>

              <TabsContent value="song" className="space-y-4 pt-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs">Song name</Label>
                    <Input
                      value={project.songName}
                      onChange={(e) => setProject({ ...project, songName: e.target.value })}
                      placeholder="Song title"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Artist</Label>
                    <Input
                      value={project.artist}
                      onChange={(e) => setProject({ ...project, artist: e.target.value })}
                      placeholder="Artist name"
                    />
                  </div>
                </div>

                <div>
                  <Label className="text-xs">Audio file (optional if you upload stems)</Label>
                  <label className="mt-1 flex cursor-pointer items-center justify-center gap-2 rounded-lg border-2 border-dashed border-border bg-background/40 px-4 py-6 text-sm hover:border-primary">
                    <Upload className="size-4 text-primary" />
                    {project.audioUrl ? "Replace audio" : "Upload full song, or skip and use stems"}
                    <input
                      type="file"
                      accept="audio/*,video/*,.mp3,.wav,.m4a,.aac,.ogg,.flac,.mp4,.mov,.webm,.mkv"
                      className="hidden"
                      onChange={(e) => e.target.files?.[0] && uploadAudio(e.target.files[0])}
                    />
                  </label>
                </div>

                {project.youtubeId && !project.audioUrl && (
                  <div className="space-y-2 rounded-lg border border-border bg-background/40 p-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span>Playing from YouTube</span>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setProject({ ...project, youtubeId: null })}
                      >
                        Remove
                      </Button>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="w-full gap-2"
                      disabled={fetchingYtAudio}
                      onClick={() => project.youtubeId && void fetchYouTubeAudio(project.youtubeId)}
                    >
                      {fetchingYtAudio ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <Download className="size-4" />
                      )}
                      {fetchingYtAudio ? "Downloading audio…" : "Download audio (enables export & auto-sync)"}
                    </Button>
                  </div>
                )}
                <Button asChild variant="secondary" size="sm" className="w-full gap-2">
                  <Link to="/catalog">
                    <Search className="size-4" /> Find a song on YouTube
                  </Link>
                </Button>

                <div>
                  <Label className="text-xs">Lyrics (one line per row)</Label>
                  <Textarea
                    value={lyricsText}
                    onChange={(e) => updateLines(e.target.value)}
                    placeholder={
                      "Paste your lyrics here\nOne line per row\nEach row = one karaoke caption"
                    }
                    className="min-h-[200px] font-mono text-sm"
                  />
                  <p className="mt-1 text-xs text-muted-foreground">{project.lines.length} lines</p>
                </div>
              </TabsContent>

              <TabsContent value="stems" className="pt-4">
                <StemMixer project={project} setProject={setProject} />
              </TabsContent>

              <TabsContent value="bg" className="pt-4">
                <BackgroundPicker project={project} setProject={setProject} />
              </TabsContent>

              <TabsContent value="style" className="pt-4">
                <StylePanel project={project} setProject={setProject} />
              </TabsContent>
            </Tabs>

            <div className="rounded-xl border border-border bg-card/40 p-4 text-xs text-muted-foreground space-y-2">
              <p className="font-semibold text-foreground">How it works</p>
              <ol className="list-decimal pl-4 space-y-1">
                <li>Fill in song info, upload audio or stems, paste lyrics</li>
                <li>
                  Press <span className="font-mono bg-muted px-1 rounded">Space</span> on each line
                  as the song plays to sync
                </li>
                <li>Customize background & style</li>
                <li>Use the Stems tab to mute/mix vocals, backing, instruments</li>
              </ol>
            </div>
          </div>
        </div>
      </main>

      <footer className="border-t border-border/50 mt-12 py-6 text-center text-xs text-muted-foreground">
        ZKARAOKE Maker — free karaoke video creator
      </footer>
    </div>
  );
}
