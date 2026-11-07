import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { matchesHeardLyric } from "./lyric-match";

const Input = z.object({
  audioBase64: z.string().min(16),
  chunkStartSec: z.number().min(0),
  chunkDurationSec: z.number().min(1),
  lines: z.array(z.string()).min(1).max(40),
  songName: z.string().optional(),
  artist: z.string().optional(),
});

export interface AlignedLine {
  index: number;
  time: number;
  confidence: number;
  /** Absolute start time of each word in the line, or null if not heard. */
  words?: Array<number | null>;
}

/**
 * Sends one chunk of the song (16 kHz mono WAV, base64) to a multimodal model
 * together with the next unsynced lyric lines and asks when each line is sung.
 */
export const alignLyricsChunk = createServerFn({ method: "POST" })
  .inputValidator(Input)
  .handler(async ({ data }): Promise<{ results: AlignedLine[] }> => {
    const apiKey = process.env["LOVABLE_API_KEY"];
    if (!apiKey) throw new Error("Missing LOVABLE_API_KEY");

    const numbered = data.lines
      .map((t, i) => `${i}: ${t}   [${t.trim().split(/\s+/).filter(Boolean).length} words]`)
      .join("\n");

    const prompt = [
      `You are a forced-aligner for karaoke. You are given a ${data.chunkDurationSec.toFixed(1)} second audio excerpt of a song`,
      data.songName ? `("${data.songName}"${data.artist ? ` by ${data.artist}` : ""})` : "",
      `and a list of lyric lines, in order, that have NOT been timed yet.`,
      ``,
      `Listen to the audio. For every listed line that is actually SUNG in this excerpt,`,
      `report the time in seconds (relative to the START of this excerpt, 2 decimals)`,
      `at which the FIRST WORD of that line begins, AND the start time of EVERY word in that line`,
      `(the "words" array must have exactly one entry per word, in order, using the word count shown).`,
      `Mark a word start at the onset of its first syllable (the consonant attack), not when the vowel peaks.`,
      `Use null for a word you cannot hear clearly.`,
      ``,
      `Rules:`,
      `- Lines are sung in the given order; times must strictly increase.`,
      `- Treat every numbered line as a separate occurrence, even when chorus text repeats.`,
      `- Use the surrounding numbered lines to identify the correct occurrence in the song.`,
      `- Only report lines you actually hear in this excerpt. Skip anything sung later.`,
      `- Match the exact words, not merely a similar melody or repeated chorus.`,
      `- Before matching, independently transcribe the words you actually hear as heardText. Do not copy the supplied lyric into heardText unless it is truly audible.`,
      `- Intro vocalizations such as "oh oh oh", "ooh", "ah", humming and wordless singing are NOT the start of an unrelated lyric. Wait for the first actual word of the supplied line.`,
      `- Only match those vocalizations when they are explicitly written in the supplied lyric. If the line starts with "oh" followed by real words, verify the following words too; an isolated intro "oh" is not enough.`,
      `- heardText must contain the complete matched line only, excluding preceding intro sounds. Set time to the onset of that matched line, never to preceding vocalizations. Omit incomplete or uncertain matches.`,
      `- A line already underway at the excerpt start should have time 0.00.`,
      `- confidence is 0 to 1. Use less than 0.7 when the words are obscured or uncertain.`,
      `- Never invent evenly spaced times. If you are unsure, omit the line.`,
      `- Ignore instrumental sections, intros, outros, ad-libs and backing-vocal echoes.`,
      `- Precision matters: aim for +/- 0.05s. Listen carefully to the exact moment the singer starts.`,
      `- Word times must increase within a line and lie between this line's start and the next line's start.`,
      ``,
      `Lyric lines:`,
      numbered,
      ``,
      `Respond with ONLY a JSON object: {"lines":[{"index":0,"heardText":"the actual words heard","time":12.34,"words":[12.34,12.71,13.05],"confidence":0.95}]}`,
    ].join("\n");

    const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Lovable-API-Key": apiKey,
        "X-Lovable-AIG-SDK": "fetch",
      },
      body: JSON.stringify({
        model: "google/gemini-3.1-pro-preview",
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              {
                type: "input_audio",
                input_audio: { data: data.audioBase64, format: "wav" },
              },
            ],
          },
        ],
        response_format: { type: "json_object" },
        temperature: 0,
      }),
      // Fail cleanly so the browser can retry instead of waiting forever.
      signal: AbortSignal.timeout(100_000),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      if (res.status === 402) {
        throw new Error(
          "AI auto-sync is out of credits. Add AI credits to your Lovable workspace to keep using it.",
        );
      }
      if (res.status === 429) {
        throw new Error("AI auto-sync is rate limited right now. Wait a moment and try again.");
      }
      if (res.status === 403) {
        throw new Error(
          "AI auto-sync is blocked by a workspace limit. Raise the AI usage limit in workspace settings.",
        );
      }
      throw new Error(`Alignment failed (${res.status}): ${body.slice(0, 300)}`);
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = json.choices?.[0]?.message?.content ?? "";
    const match = content.match(/\{[\s\S]*\}/);
    if (!match) return { results: [] };

    let parsed: unknown;
    try {
      parsed = JSON.parse(match[0]);
    } catch {
      return { results: [] };
    }

    const raw = (parsed as {
      lines?: Array<{ index?: number; time?: number; confidence?: number; words?: unknown; heardText?: unknown }>;
    }).lines ?? [];
    const results: AlignedLine[] = [];
    let last = -Infinity;
    let lastIndex = -1;
    const ordered = raw.slice().sort((a, b) => Number(a.index) - Number(b.index));
    for (const item of ordered) {
      const index = Number(item?.index);
      const rel = Number(item?.time);
      const confidence = Number(item?.confidence ?? 0.5);
      if (!Number.isFinite(index) || !Number.isFinite(rel)) continue;
      if (index < 0 || index >= data.lines.length) continue;
      if (!Number.isInteger(index) || !matchesHeardLyric(data.lines[index], item.heardText)) continue;
      if (rel < -0.5 || rel > data.chunkDurationSec + 0.5) continue;
      if (index <= lastIndex) continue;
      const abs = +(data.chunkStartSec + Math.max(0, rel)).toFixed(2);
      if (abs <= last) continue;
      last = abs;
      lastIndex = index;
      const wordCount = data.lines[index].trim().split(/\s+/).filter(Boolean).length;
      let words: Array<number | null> | undefined;
      if (Array.isArray(item.words) && item.words.length === wordCount) {
        let prevW = abs - 0.01;
        words = item.words.map((w, wi) => {
          const n = Number(w);
          if (w === null || !Number.isFinite(n)) return null;
          const a = wi === 0 ? abs : +(data.chunkStartSec + Math.max(0, n)).toFixed(2);
          if (a <= prevW || a > abs + 20) return null;
          prevW = a;
          return a;
        });
      }
      results.push({
        index,
        time: abs,
        words,
        confidence: Math.min(1, Math.max(0, Number.isFinite(confidence) ? confidence : 0.5)),
      });
    }
    results.sort((a, b) => a.index - b.index);
    return { results };
  });
