import { describe, expect, test } from "bun:test";
import { matchesHeardLyric } from "./lyric-match";

describe("intro vocal matching", () => {
  test("oh oh oh cannot take the timestamp for a real lyric", () => {
    expect(matchesHeardLyric("Here comes the sun", "oh oh oh")).toBe(false);
  });
  test("oh oh oh is allowed when explicitly pasted as a lyric", () => {
    expect(matchesHeardLyric("Oh oh oh", "oh oh oh")).toBe(true);
  });
  test("intro sounds cannot be prepended to a matching lyric", () => {
    expect(matchesHeardLyric("Here comes the sun", "oh oh oh here comes the sun")).toBe(false);
  });
  test("missing heard evidence is not a confirmed match", () => {
    expect(matchesHeardLyric("Here comes the sun", undefined)).toBe(false);
  });
  test("punctuation and case do not discard a real match", () => {
    expect(matchesHeardLyric("Oh, don’t go!", "oh don't go")).toBe(true);
  });
});