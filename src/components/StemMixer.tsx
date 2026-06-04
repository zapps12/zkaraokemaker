import type { KaraokeProject, StemFile } from "@/lib/karaoke-types";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Upload, Mic, Music, Drum } from "lucide-react";

type Key = "vocals" | "backing" | "instruments";

const META: Record<Key, { label: string; icon: React.ComponentType<{ className?: string }>; hint: string }> = {
  vocals: { label: "Vocals", icon: Mic, hint: "Lead vocal stem" },
  backing: { label: "Backing", icon: Music, hint: "Backing vocals / harmonies" },
  instruments: { label: "Instruments", icon: Drum, hint: "Drums, bass, instrumental" },
};

interface Props {
  project: KaraokeProject;
  setProject: (p: KaraokeProject) => void;
}

export function StemMixer({ project, setProject }: Props) {
  const upload = (key: Key, file: File) => {
    const url = URL.createObjectURL(file);
    const stem: StemFile = { name: file.name, url, enabled: true, volume: 1 };
    setProject({ ...project, stems: { ...project.stems, [key]: stem } });
  };

  const update = (key: Key, patch: Partial<StemFile>) => {
    const cur = project.stems[key];
    if (!cur) return;
    setProject({ ...project, stems: { ...project.stems, [key]: { ...cur, ...patch } } });
  };

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        Upload separate stem files to mix vocals, backing, and instruments independently. (Free version doesn't auto-separate.)
      </p>
      {(Object.keys(META) as Key[]).map((key) => {
        const stem = project.stems[key];
        const { label, icon: Icon, hint } = META[key];
        return (
          <div key={key} className="rounded-lg border border-border bg-card/50 p-3">
            <div className="flex items-center gap-3">
              <Icon className="size-5 text-primary" />
              <div className="flex-1">
                <div className="font-medium">{label}</div>
                <div className="text-xs text-muted-foreground truncate">
                  {stem ? stem.name : hint}
                </div>
              </div>
              {stem && (
                <Switch
                  checked={stem.enabled}
                  onCheckedChange={(v) => update(key, { enabled: v })}
                />
              )}
              <label className="cursor-pointer rounded-md border border-border bg-muted px-2 py-1 text-xs hover:bg-muted/70">
                <Upload className="inline size-3 mr-1" />
                {stem ? "Replace" : "Upload"}
                <input
                  type="file"
                  accept="audio/*,video/*,.mp3,.wav,.m4a,.aac,.ogg,.flac,.mp4,.mov,.webm,.mkv"
                  className="hidden"
                  onChange={(e) => e.target.files?.[0] && upload(key, e.target.files[0])}
                />
              </label>
            </div>
            {stem && (
              <div className="mt-3 flex items-center gap-3">
                <span className="text-xs text-muted-foreground w-12">Vol {Math.round(stem.volume * 100)}</span>
                <Slider
                  value={[stem.volume * 100]}
                  max={100}
                  step={1}
                  onValueChange={([v]) => update(key, { volume: v / 100 })}
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
