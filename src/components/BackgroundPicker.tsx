import type { KaraokeProject } from "@/lib/karaoke-types";
import { Button } from "@/components/ui/button";
import { Image as ImageIcon, Film, Palette, Loader2, CheckCircle2 } from "lucide-react";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { uploadMedia } from "@/lib/media-upload";
import { toast } from "sonner";

interface Props {
  project: KaraokeProject;
  setProject: (p: KaraokeProject) => void;
}

const PRESET_COLORS = ["#1a0b2e", "#000000", "#0b1d3a", "#2d0a1f", "#0a2d1f", "#3a1a0b"];

export function BackgroundPicker({ project, setProject }: Props) {
  const [uploading, setUploading] = useState(false);

  const setBg = (patch: Partial<KaraokeProject["background"]>) => {
    setProject({ ...project, background: { ...project.background, ...patch } });
  };

  const upload = async (kind: "image" | "video", file: File) => {
    const expectedType = kind === "video" ? "video/" : "image/";
    const expectedExtensions = kind === "video"
      ? /\.(mp4|mov|webm|mkv|m4v)$/i
      : /\.(png|jpe?g|webp|gif|avif)$/i;
    if (!file.type.startsWith(expectedType) && !expectedExtensions.test(file.name)) {
      toast.error(`Choose a valid ${kind} file`);
      return;
    }

    const previousUrl = project.background.url;
    const localUrl = URL.createObjectURL(file);
    setProject({
      ...project,
      background: { ...project.background, type: kind, url: localUrl, path: null, name: file.name },
    });
    if (previousUrl?.startsWith("blob:")) URL.revokeObjectURL(previousUrl);

    const { data } = await supabase.auth.getSession();
    if (!data.session) return;
    setUploading(true);
    try {
      const { path, url } = await uploadMedia(data.session.user.id, file, "background");
      setProject({
        ...project,
        background: { ...project.background, type: kind, url, path, name: file.name },
      });
    } catch (e) {
      console.error(e);
      toast.error("Cloud upload failed — using local file only");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <label className="cursor-pointer">
          <Button asChild variant="secondary" size="sm">
            <span>
              {uploading ? <Loader2 className="size-4 animate-spin" /> : <ImageIcon className="size-4" />}
              Upload image
            </span>
          </Button>
          <input type="file" accept="image/*" className="hidden"
            onChange={(e) => e.target.files?.[0] && upload("image", e.target.files[0])} />
        </label>
        <label className="cursor-pointer">
          <Button asChild variant={project.background.type === "video" ? "default" : "secondary"} size="sm">
            <span><Film className="size-4" /> Upload video</span>
          </Button>
          <input type="file" accept="video/*,.mp4,.mov,.webm,.mkv,.m4v" className="hidden"
            onChange={(e) => {
              if (e.target.files?.[0]) void upload("video", e.target.files[0]);
              e.target.value = "";
            }} />
        </label>
        <Button
          variant={project.background.type === "color" ? "default" : "ghost"}
          size="sm"
          onClick={() => setBg({ type: "color", url: null, path: null, name: null })}
        >
          <Palette className="size-4" /> Solid color
        </Button>
      </div>

      <div className="flex flex-wrap gap-2">
        {PRESET_COLORS.map((c) => (
          <button
            key={c}
            onClick={() => setBg({ type: "color", url: null, path: null, color: c })}
            className="size-8 rounded-full border-2 border-border ring-offset-2 ring-offset-background hover:ring-2 hover:ring-primary"
            style={{ background: c }}
            aria-label={`Color ${c}`}
          />
        ))}
        <input
          type="color"
          value={project.background.color}
          onChange={(e) => setBg({ color: e.target.value })}
          className="size-8 cursor-pointer rounded-full border-2 border-border bg-transparent"
        />
      </div>

      {project.background.url && (
        <div className="text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1"><CheckCircle2 className="size-3 text-primary" />
          {project.background.name || `${project.background.type === "image" ? "Image" : "Video"} background`}</span>
          {project.background.path ? " (cloud)" : " (local only — sign in to save)"}
        </div>
      )}
    </div>
  );
}
