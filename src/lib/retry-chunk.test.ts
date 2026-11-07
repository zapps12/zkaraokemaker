import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { isFatalSyncError, runWithRetry } from "./retry-chunk";

describe("auto-sync section retry", () => {
  it("retries a section that never answers instead of freezing", async () => {
    let calls = 0;
    const result = await runWithRetry(
      () => {
        calls++;
        return calls === 1 ? new Promise<string>(() => undefined) : Promise.resolve("ok");
      },
      { attempts: 3, timeoutMs: 20 },
    );
    assert.equal(result, "ok");
    assert.equal(calls, 2);
  });
  it("gives up after the allowed attempts", async () => {
    let calls = 0;
    await assert.rejects(
      runWithRetry(() => { calls++; return Promise.reject(new Error("network")); }, { attempts: 3, timeoutMs: 50 }),
    );
    assert.equal(calls, 3);
  });
  it("does not retry when credits are out", async () => {
    let calls = 0;
    await assert.rejects(
      runWithRetry(
        () => { calls++; return Promise.reject(new Error("AI auto-sync is out of credits.")); },
        { attempts: 3, timeoutMs: 50, isFatal: isFatalSyncError },
      ),
    );
    assert.equal(calls, 1);
  });
  it("retries immediately when the page comes back from the background", async () => {
    let calls = 0;
    let abort: ((reason: string) => void) | undefined;
    const pending = runWithRetry(
      () => { calls++; return calls === 1 ? new Promise<string>(() => undefined) : Promise.resolve("back"); },
      { attempts: 2, timeoutMs: 10_000, onAttemptStart: (a) => { abort = a; } },
    );
    abort?.("Page was in the background");
    assert.equal(await pending, "back");
  });
});
