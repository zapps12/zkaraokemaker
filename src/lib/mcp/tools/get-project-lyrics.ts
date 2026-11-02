import { defineTool, ToolError } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser } from "../supabase";
import { buildLrc } from "@/lib/export-lrc";
import type { KaraokeProject } from "@/lib/karaoke-types";

export default defineTool({
  name: "get_project_lyrics",
  title: "Get project lyrics",
  description: "Get a saved project's lyrics with their sync timestamps, as lines and as an .LRC file.",
  inputSchema: { id: z.string().uuid().describe("Project id from list_projects.") },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ id }, ctx) => {
    const { data, error } = await supabaseForUser(ctx)
      .from("karaoke_projects").select("id, name, data").eq("id", id).maybeSingle();
    if (error) throw new ToolError(error.message);
    if (!data) throw new ToolError("Project not found.");
    const d = data.data as unknown as KaraokeProject;
    const lines = (d?.lines ?? []).map((l) => ({ text: l.text, time: l.time }));
    const lrc = buildLrc({ ...d, songName: d?.songName || data.name, lines: d?.lines ?? [] });
    return {
      content: [{ type: "text", text: lrc }],
      structuredContent: { id: data.id, name: data.name, artist: d?.artist ?? "", lines, lrc },
    };
  },
});
