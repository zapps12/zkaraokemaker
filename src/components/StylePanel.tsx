import type { KaraokeProject } from "@/lib/karaoke-types";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";

interface Props {
  project: KaraokeProject;
  setProject: (p: KaraokeProject) => void;
}

const FONTS = [
  "'Inter', sans-serif",
  "'Georgia', serif",
  "'Impact', sans-serif",
  "'Courier New', monospace",
  "'Comic Sans MS', cursive",
  "'Bebas Neue', sans-serif",
  "'Gagalin', sans-serif",
  "'LT Karaoke', sans-serif",
  "'OpenDyslexic', sans-serif",
  "'Twinkl', sans-serif",
  "'Century Gothic', sans-serif",
];

export function StylePanel({ project, setProject }: Props) {
  const set = (patch: Partial<KaraokeProject["style"]>) => {
    setProject({ ...project, style: { ...project.style, ...patch } });
  };
  return (
    <div className="space-y-4">
      <div>
        <Label className="text-xs">Active line color</Label>
        <div className="flex items-center gap-2 mt-1">
          <Input type="color" value={project.style.activeColor}
            onChange={(e) => set({ activeColor: e.target.value })}
            className="h-9 w-16 p-1" />
          <Input value={project.style.activeColor} onChange={(e) => set({ activeColor: e.target.value })} className="font-mono" />
        </div>
      </div>
      <div>
        <Label className="text-xs">Other lines color</Label>
        <div className="flex items-center gap-2 mt-1">
          <Input type="color" value={project.style.inactiveColor}
            onChange={(e) => set({ inactiveColor: e.target.value })}
            className="h-9 w-16 p-1" />
          <Input value={project.style.inactiveColor} onChange={(e) => set({ inactiveColor: e.target.value })} className="font-mono" />
        </div>
      </div>
      <div>
        <div className="flex items-center justify-between">
          <Label className="text-xs">Line across lyrics</Label>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={project.style.showLine !== false}
              onChange={(e) => set({ showLine: e.target.checked })}
            />
            Show
          </label>
        </div>
        <div className="flex items-center gap-2 mt-1">
          <Input
            type="color"
            value={project.style.lineColor ?? "#ffd84d"}
            onChange={(e) => set({ lineColor: e.target.value })}
            className="h-9 w-16 p-1"
          />
          <Input
            value={project.style.lineColor ?? "#ffd84d"}
            onChange={(e) => set({ lineColor: e.target.value })}
            className="font-mono"
          />
        </div>
      </div>
      <div>
        <Label className="text-xs">Font</Label>
        <select
          value={project.style.fontFamily}
          onChange={(e) => set({ fontFamily: e.target.value })}
          className="mt-1 w-full rounded-md border border-input bg-input px-3 py-2 text-sm"
        >
          {FONTS.map((f) => (
            <option key={f} value={f} style={{ fontFamily: f }}>{f.replace(/['",]/g, "").split(" ")[0]}</option>
          ))}
        </select>
      </div>
      <div>
        <Label className="text-xs">Font size ({project.style.fontSize}px)</Label>
        <Slider value={[project.style.fontSize]} min={24} max={96} step={2}
          onValueChange={([v]) => set({ fontSize: v })} className="mt-2" />
      </div>
    </div>
  );
}
