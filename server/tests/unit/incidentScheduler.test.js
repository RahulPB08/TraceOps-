import { describe, it, expect, vi } from "vitest";
import { createIncidentScheduler } from "../../src/schedulers/incident.scheduler.js";

describe("incidentScheduler", () => {
  it("isolates individual rule failures and continues evaluating remaining rules", async () => {
    const rules = [{ _id: "r1" }, { _id: "r2" }, { _id: "r3" }];
    const evaluateFn = vi
      .fn()
      .mockRejectedValueOnce(new Error("DB timeout"))
      .mockResolvedValueOnce({ status: "healthy" })
      .mockResolvedValueOnce({ status: "breached" });
    const recordRuleError = vi.fn().mockResolvedValue({});

    const scheduler = createIncidentScheduler({
      tickIntervalMs: 1000,
      concurrency: 2,
      loadDueRules: vi.fn().mockResolvedValue(rules),
      evaluateFn,
      recordRuleError,
      nowFn: () => new Date("2026-12-25T10:00:00.000Z")
    });

    const result = await scheduler.runCycle();
    expect(result).toEqual({ evaluated: 2, errors: 1 });
    expect(recordRuleError).toHaveBeenCalledTimes(1);
    expect(recordRuleError).toHaveBeenCalledWith("r1", expect.any(Date));
  });

  it("prevents overlapping scheduler cycles and honors bounded concurrency", async () => {
    let active = 0;
    let maxActive = 0;
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });

    const evaluateFn = vi.fn(async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await gate;
      active -= 1;
    });

    const scheduler = createIncidentScheduler({
      concurrency: 2,
      loadDueRules: vi.fn().mockResolvedValue([{ _id: "1" }, { _id: "2" }, { _id: "3" }]),
      evaluateFn,
      recordRuleError: vi.fn()
    });

    const first = scheduler.runCycle();
    const second = scheduler.runCycle();
    expect(second).toBe(first);

    await new Promise((resolve) => setTimeout(resolve, 15));
    expect(maxActive).toBeLessThanOrEqual(2);

    release();
    await first;
    expect(maxActive).toBe(2);
  });

  it("starts and stops cleanly without leaving active timers", async () => {
    const scheduler = createIncidentScheduler({
      tickIntervalMs: 60000,
      loadDueRules: vi.fn().mockResolvedValue([]),
      evaluateFn: vi.fn(),
      recordRuleError: vi.fn()
    });

    scheduler.start();
    expect(scheduler.isRunning()).toBe(true);
    await scheduler.stop();
    expect(scheduler.isRunning()).toBe(false);
  });
});
