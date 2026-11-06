/** Compare independently heard words with the supplied lyric, ignoring typography only. */
export function matchesHeardLyric(lyric: string, heardText: unknown): boolean {
  if (typeof heardText !== "string") return false;
  const normalize = (text: string) => text.normalize("NFKC").toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .trim().replace(/\s+/g, " ");
  const expected = normalize(lyric);
  return expected.length > 0 && expected === normalize(heardText);
}