import { defineTool, ToolError } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser } from "../supabase";
import { defaultProject } from "@/lib/karaoke-types";

export default defineTool({
  name: "create_project",
  title: "Create karaoke project",
  description: "Create a new saved project from a song name, artist and lyrics (one line per lyric line). Sync and audio are done later in the app.",
  inputSchema: {
    songName: z.string().trim().min(1).max(200).describe("Song title."),
    artist: z.string().trim().max(200).optional().describe("Artist name."),
    lyrics: z.string().max(20000).describe("Lyrics, one lyric line per text line."),
  },
  annotations: { readOnlyHint: false, idempotentHint: false, openWorldHint: false },
  handler: async ({ songName, artist, lyrics }, ctx) => {
    const userId = ctx.getUserId();
    if (!userId) throw new ToolError("Not signed in.");
    const project = defaultProject();
    project.songName = songName;
    project.artist = artist ?? "";
    project.lines = lyrics.split(/\r?\n/).map((t) => t.trim()).filter(Boolean).map((text) => ({ text, time: null }));
    const { data, error } = await supabaseForUser(ctx)
      .from("karaoke_projects")
      .insert({ user_id: userId, name: songName, data: JSON.parse(JSON.stringify(project)) })
      .select("id").single();
    if (error) throw new ToolError(error.message);
    return {
      content: [{ type: "text", text: `Created project ${data.id} with ${project.lines.length} lines. Open it from My Projects to add audio and sync.` }],
      structuredContent: { id: data.id, lines: project.lines.length },
    };
  },
});
