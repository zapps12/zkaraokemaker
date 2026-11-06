import { describe, it as test } from "node:test";
import { strict as assert } from "node:assert";
import { matchesHeardLyric } from "./lyric-match";

describe("intro vocal matching", () => {
  test("oh oh oh cannot take the timestamp for a real lyric", () => {
    assert.equal(matchesHeardLyric("Here comes the sun", "oh oh oh"), false);
  });
  test("oh oh oh is allowed when explicitly pasted as a lyric", () => {
    assert.equal(matchesHeardLyric("Oh oh oh", "oh oh oh"), true);
  });
  test("intro sounds cannot be prepended to a matching lyric", () => {
    assert.equal(matchesHeardLyric("Here comes the sun", "oh oh oh here comes the sun"), false);
  });
  test("missing heard evidence is not a confirmed match", () => {
    assert.equal(matchesHeardLyric("Here comes the sun", undefined), false);
  });
  test("punctuation and case do not discard a real match", () => {
    assert.equal(matchesHeardLyric("Oh, don’t go!", "oh don't go"), true);
  });
});