import { auth, defineMcp } from "@lovable.dev/mcp-js";
import listProjects from "./tools/list-projects";
import getProjectLyrics from "./tools/get-project-lyrics";
import createProject from "./tools/create-project";

// Vite inlines the stable ref; the published SUPABASE_URL may be a proxy.
const projectRef = import.meta.env["VITE_SUPABASE_PROJECT_ID"] ?? "project-ref-unset";

export default defineMcp({
  name: "zkaraoke-maker",
  title: "ZKARAOKE Maker",
  version: "0.1.0",
  instructions: "Tools for ZKARAOKE Maker: list your saved karaoke projects, read their synced lyrics (.LRC), and create new projects from lyrics.",
  auth: auth.oauth.issuer({
    issuer: `https://${projectRef}.supabase.co/auth/v1`,
    acceptedAudiences: "authenticated",
  }),
  tools: [listProjects, getProjectLyrics, createProject],
});
