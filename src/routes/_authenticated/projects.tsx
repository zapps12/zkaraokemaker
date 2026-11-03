import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/Logo";
import { Loader2, Plus, Trash2, Music2 } from "lucide-react";
import { toast } from "sonner";
import { useWebMCP } from "use-webmcp-tool";
import { runWebMCPTool } from "@/lib/webmcp-telemetry";
import { stashLoad } from "@/lib/project-storage";
import type { KaraokeProject } from "@/lib/karaoke-types";

export const Route = createFileRoute("/_authenticated/projects")({
  head: () => ({ meta: [{ title: "My Projects — ZKARAOKE Maker" }] }),
  component: ProjectsPage,
});

interface Row {
  id: string;
  name: string;
  data: KaraokeProject;
  updated_at: string;
}

function ProjectsPage() {
  const navigate = useNavigate();
  const [rows, setRows] = useState<Row[] | null>(null);

  const load = async () => {
    const { data, error } = await supabase
      .from("karaoke_projects")
      .select("id, name, data, updated_at")
      .order("updated_at", { ascending: false });
    if (error) { toast.error(error.message); return; }
    setRows((data ?? []) as unknown as Row[]);
  };

  useEffect(() => { load(); }, []);

  useWebMCP({
    name: "list_projects",
    description: "List the karaoke projects shown on this My Projects page.",
    annotations: { readOnlyHint: true, untrustedContentHint: true },
    execute: () =>
      runWebMCPTool("list_projects", () => {
        if (rows === null) return "Projects are still loading.";
        if (rows.length === 0) return "No projects shown.";
        return rows.map((r) => `${r.id}: ${r.name || "Untitled"} (${r.data?.lines?.length ?? 0} lines)`).join("\n");
      }),
  });

  const open = (r: Row) => {
    stashLoad({ ...r.data, /* keep name in songName if missing */ });
    navigate({ to: "/", search: { load: r.id } as any });
  };

  const remove = async (id: string) => {
    if (!confirm("Delete this project?")) return;
    const { error } = await supabase.from("karaoke_projects").delete().eq("id", id);
    if (error) { toast.error(error.message); return; }
    setRows((rs) => rs?.filter((r) => r.id !== id) ?? null);
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    navigate({ to: "/auth" });
  };

  return (
    <div className="min-h-screen">
      <header className="border-b border-border/50 backdrop-blur-md sticky top-0 z-10 bg-background/60">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <Link to="/"><Logo className="h-8 md:h-10" /></Link>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={signOut}>Sign out</Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8">
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-2xl md:text-3xl font-bold">My projects</h1>
          <Button onClick={() => navigate({ to: "/" })} className="gap-2">
            <Plus className="size-4" /> New project
          </Button>
        </div>

        {rows === null && (
          <div className="flex justify-center py-20"><Loader2 className="animate-spin size-6 text-muted-foreground" /></div>
        )}

        {rows && rows.length === 0 && (
          <div className="rounded-xl border border-dashed border-border p-10 text-center text-muted-foreground">
            <Music2 className="mx-auto size-8 mb-3 text-primary" />
            No projects yet. Create one and hit "Save to cloud".
          </div>
        )}

        {rows && rows.length > 0 && (
          <ul className="grid gap-3 sm:grid-cols-2">
            {rows.map((r) => (
              <li key={r.id} className="rounded-xl border border-border bg-card/50 p-4 flex flex-col gap-2">
                <button onClick={() => open(r)} className="text-left">
                  <p className="font-semibold truncate">{r.name || "Untitled"}</p>
                  <p className="text-xs text-muted-foreground">
                    {r.data?.artist ? `${r.data.artist} • ` : ""}
                    {r.data?.lines?.length ?? 0} lines • updated {new Date(r.updated_at).toLocaleDateString()}
                  </p>
                </button>
                <div className="flex gap-2 mt-1">
                  <Button size="sm" variant="default" onClick={() => open(r)}>Continue</Button>
                  <Button size="sm" variant="ghost" onClick={() => remove(r.id)} className="gap-1 text-destructive">
                    <Trash2 className="size-3.5" /> Delete
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}

        <p className="mt-6 text-xs text-muted-foreground">
          Note: audio, stems, and background files are stored on your device only — you'll need to re-upload them when reopening a saved project.
        </p>
      </main>
    </div>
  );
}
