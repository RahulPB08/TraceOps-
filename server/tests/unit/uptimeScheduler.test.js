import { describe, expect, it, vi } from "vitest";
import { createUptimeScheduler } from "../../src/schedulers/uptime.scheduler.js";

describe("createUptimeScheduler", () => {
  it("respects per-project and global concurrency limits, skips processed slots, and isolates failures", async () => {
    const fixedNow = new Date("2026-12-25T12:00:30Z");
    const slot = new Date("2026-12-25T12:00:00Z");
    const monitors = [
      { _id: "m1", projectId: "p1", intervalSeconds: 60, lastProcessedSlot: null },
      { _id: "m2", projectId: "p1", intervalSeconds: 60, lastProcessedSlot: null },
      // Already processed in current slot -> must be skipped
      { _id: "m3", projectId: "p2", intervalSeconds: 60, lastProcessedSlot: slot },
      { _id: "m4", projectId: "p2", intervalSeconds: 60, lastProcessedSlot: null }
    ];

    const probed = [];
    const processed = [];

    const scheduler = createUptimeScheduler({
      tickIntervalMs: 60000,
      globalConcurrency: 2,
      perProjectConcurrency: 1,
      loadDueMonitors: vi.fn().mockResolvedValue(monitors),
      probeFn: vi.fn(async (m) => {
        probed.push(m._id);
        if (m._id === "m1") throw new Error("Simulated probe failure");
        return { success: true, outcome: "success", statusCode: 200, responseTimeMs: 25 };
      }),
      processResultFn: vi.fn(async (m) => processed.push(m._id)),
      nowFn: () => fixedNow
    });

    const summary = await scheduler.runCycle();
    expect(probed).toEqual(["m1", "m4"]);
    expect(processed).toEqual(["m4"]);
    expect(summary).toEqual({ executed: 1, errors: 1 });
  });

  it("prevents overlapping cycles and stops gracefully", async () => {
    let release;
    const scheduler = createUptimeScheduler({
      tickIntervalMs: 60000,
      loadDueMonitors: () =>
        new Promise((resolve) => {
          release = () => resolve([]);
        })
    });

    const c1 = scheduler.runCycle();
    const c2 = scheduler.runCycle();
    expect(c1).toBe(c2);

    release();
    await c1;
    await scheduler.stop();
    expect(scheduler.isRunning()).toBe(false);
  });
});
