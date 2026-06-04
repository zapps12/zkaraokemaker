import type { KaraokeProject } from "@/lib/karaoke-types";
import { Button } from "@/components/ui/button";
import { Image as ImageIcon, Film, Palette } from "lucide-react";

interface Props {
  project: KaraokeProject;
  setProject: (p: KaraokeProject) => void;
}

const PRESET_COLORS = ["#1a0b2e", "#000000", "#0b1d3a", "#2d0a1f", "#0a2d1f", "#3a1a0b"];

export function BackgroundPicker({ project, setProject }: Props) {
  const setBg = (patch: Partial<KaraokeProject["background"]>) => {
    setProject({ ...project, background: { ...project.background, ...patch } });
  };

  const upload = (kind: "image" | "video", file: File) => {
    const url = URL.createObjectURL(file);
    setBg({ type: kind, url });
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <label className="cursor-pointer">
          <Button asChild variant="secondary" size="sm">
            <span><ImageIcon className="size-4" /> Upload image</span>
          </Button>
          <input type="file" accept="image/*" className="hidden"
            onChange={(e) => e.target.files?.[0] && upload("image", e.target.files[0])} />
        </label>
        <label className="cursor-pointer">
          <Button asChild variant="secondary" size="sm">
            <span><Film className="size-4" /> Upload video</span>
          </Button>
          <input type="file" accept="video/*" className="hidden"
            onChange={(e) => e.target.files?.[0] && upload("video", e.target.files[0])} />
        </label>
        <Button
          variant={project.background.type === "color" ? "default" : "ghost"}
          size="sm"
          onClick={() => setBg({ type: "color", url: null })}
        >
          <Palette className="size-4" /> Solid color
        </Button>
      </div>

      <div className="flex flex-wrap gap-2">
        {PRESET_COLORS.map((c) => (
          <button
            key={c}
            onClick={() => setBg({ type: "color", url: null, color: c })}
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
          Current: {project.background.type === "image" ? "Image" : "Video"} background uploaded
        </div>
      )}
    </div>
  );
}
