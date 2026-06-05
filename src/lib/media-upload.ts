import { supabase } from "@/integrations/supabase/client";

const BUCKET = "karaoke-media";
const ONE_YEAR = 60 * 60 * 24 * 365;

function safeName(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100);
}

export async function uploadMedia(
  userId: string,
  file: File,
  folder: "audio" | "stems" | "background",
): Promise<{ path: string; url: string }> {
  const path = `${userId}/${folder}/${Date.now()}-${safeName(file.name)}`;
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, file, { upsert: true, contentType: file.type || undefined });
  if (error) throw error;
  const url = await getSignedUrl(path);
  return { path, url };
}

export async function getSignedUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(path, ONE_YEAR);
  if (error) throw error;
  return data.signedUrl;
}
