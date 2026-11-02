import { defineTool, ToolError } from "@lovable.dev/mcp-js";
import { supabaseForUser } from "../supabase";
import type { KaraokeProject } from "@/lib/karaoke-types";

export default defineTool({
  name: "list_projects",
  title: "List karaoke projects",
  description: "List your saved ZKARAOKE Maker projects, newest first.",
  inputSchema: {},
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async (_input, ctx) => {
    const { data, error } = await supabaseForUser(ctx)
      .from("karaoke_projects")
      .select("id, name, data, updated_at")
      .order("updated_at", { ascending: false })
      .limit(100);
    if (error) throw new ToolError(error.message);
    const projects = (data ?? []).map((r) => {
      const d = r.data as unknown as KaraokeProject | null;
      const lines = d?.lines ?? [];
      return {
        id: r.id,
        name: r.name || "Untitled",
        artist: d?.artist ?? "",
        lines: lines.length,
        syncedLines: lines.filter((l) => l.time !== null).length,
        updatedAt: r.updated_at,
      };
    });
    const text = projects.length
      ? projects.map((p) => `${p.id}: ${p.name}${p.artist ? ` — ${p.artist}` : ""} (${p.syncedLines}/${p.lines} synced)`).join("\n")
      : "No saved projects.";
    return { content: [{ type: "text", text }], structuredContent: { projects } };
  },
});
