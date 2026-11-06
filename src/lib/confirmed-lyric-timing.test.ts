import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { applyConfirmedLyricTiming } from "./confirmed-lyric-timing";

describe("actual lyric timing", () => {
  it("keeps heard lyric and word starts exactly, without sound snapping", () => {
    const result = applyConfirmedLyricTiming([{ text: "Here comes the sun", time: null }], [12.34], [[12.34, 12.71, 13.05, 13.6]], 30);
    assert.equal(result[0].time, 12.34);
    assert.deepEqual(result[0].words?.map((word) => word.time), [12.34, 12.71, 13.05, 13.6]);
  });
  it("does not invent missing lyric or word matches", () => {
    const result = applyConfirmedLyricTiming([{ text: "Missing line", time: null }, { text: "Actual lyrics", time: null }], [null, 12], [undefined, [12, null]], 30);
    assert.equal(result[0].time, null);
    assert.equal(result[1].words?.[1].time, null);
  });
  it("preserves previously manual timestamps on unmatched lyrics", () => {
    const result = applyConfirmedLyricTiming([{ text: "Manual line", time: 8 }], [null], [undefined], 30);
    assert.equal(result[0].time, 8);
  });
});