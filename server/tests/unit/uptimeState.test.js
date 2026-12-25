import { describe, expect, it } from "vitest";
import { computeNextMonitorState } from "../../src/services/uptimeState.service.js";
import {
  calculateObservedAvailability,
  calculateExpectedChecks,
  calculateMonitoringCoverage,
  getEffectiveDisplayStatus
} from "../../src/utils/uptimeMetrics.js";

describe("uptime state transitions", () => {
  const baseMonitor = {
    enabled: true,
    status: "pending",
    intervalSeconds: 60,
    failureThreshold: 3,
    recoveryThreshold: 2,
    responseTimeThresholdMs: 1000,
    consecutiveFailures: 0,
    consecutiveSuccesses: 0,
    firstFailureAt: null
  };

  it("separates availability from performance degradation", () => {
    const now = new Date("2026-12-25T12:00:00Z");
    const slowSuccess = computeNextMonitorState(
      baseMonitor,
      {
        success: true,
        outcome: "success",
        statusCode: 200,
        responseTimeMs: 2500,
        completedAt: now
      },
      now
    );
    expect(slowSuccess.updates.status).toBe("degraded");
    expect(slowSuccess.eligible).toBe(true);
    expect(slowSuccess.action).toBe("none");

    const fastSuccess = computeNextMonitorState(
      { ...baseMonitor, status: "degraded" },
      { success: true, outcome: "success", statusCode: 200, responseTimeMs: 120, completedAt: now },
      now
    );
    expect(fastSuccess.updates.status).toBe("up");
  });

  it("tracks consecutive failures to down, resets on success, and requires recovery threshold to resolve", () => {
    const t0 = new Date("2026-12-25T12:00:00Z");
    const f1 = computeNextMonitorState(
      { ...baseMonitor, status: "up" },
      {
        success: false,
        outcome: "timeout",
        statusCode: null,
        responseTimeMs: 5000,
        startedAt: t0,
        completedAt: t0
      },
      t0
    );
    expect(f1.updates.status).toBe("up");
    expect(f1.updates.consecutiveFailures).toBe(1);
    expect(f1.updates.firstFailureAt).toEqual(t0);

    const f2 = computeNextMonitorState(
      { ...baseMonitor, ...f1.updates },
      {
        success: false,
        outcome: "connection_error",
        statusCode: null,
        responseTimeMs: 50,
        completedAt: t0
      },
      t0
    );
    expect(f2.updates.status).toBe("up");
    expect(f2.updates.consecutiveFailures).toBe(2);

    const f3 = computeNextMonitorState(
      { ...baseMonitor, ...f2.updates },
      {
        success: false,
        outcome: "unexpected_status",
        statusCode: 503,
        responseTimeMs: 100,
        completedAt: t0
      },
      t0
    );
    expect(f3.updates.status).toBe("down");
    expect(f3.action).toBe("open_or_update_incident");
    expect(f3.firstFailureAt).toEqual(t0);

    // 1st recovery check keeps status down
    const r1 = computeNextMonitorState(
      { ...baseMonitor, ...f3.updates },
      { success: true, outcome: "success", statusCode: 200, responseTimeMs: 80, completedAt: t0 },
      t0
    );
    expect(r1.updates.status).toBe("down");
    expect(r1.updates.consecutiveSuccesses).toBe(1);
    expect(r1.action).toBe("none");

    // 2nd recovery check resolves incident (even if slow -> degraded)
    const r2 = computeNextMonitorState(
      { ...baseMonitor, ...r1.updates },
      { success: true, outcome: "success", statusCode: 200, responseTimeMs: 1500, completedAt: t0 },
      t0
    );
    expect(r2.updates.status).toBe("degraded");
    expect(r2.action).toBe("resolve_incident");
  });

  it("ignores non-eligible monitoring/security outcomes when updating counters", () => {
    const now = new Date("2026-12-25T12:00:00Z");
    const blocked = computeNextMonitorState(
      { ...baseMonitor, status: "up", consecutiveFailures: 1 },
      {
        success: false,
        outcome: "blocked_destination",
        statusCode: null,
        responseTimeMs: 1,
        completedAt: now
      },
      now
    );
    expect(blocked.eligible).toBe(false);
    expect(blocked.action).toBe("none");
    expect(blocked.updates.status).toBeUndefined();
    expect(blocked.updates.consecutiveFailures).toBeUndefined();
  });
});

describe("uptimeMetrics calculations", () => {
  it("guards divide-by-zero and separates coverage from availability", () => {
    expect(calculateObservedAvailability(0, 0)).toBeNull();
    expect(calculateObservedAvailability(1425, 1440)).toBe(98.96);

    const createdAt = new Date("2026-12-25T11:00:00Z");
    const from = new Date("2026-12-25T00:00:00Z");
    const to = new Date("2026-12-25T12:00:00Z");
    const expected = calculateExpectedChecks(
      { enabled: true, intervalSeconds: 60, createdAt },
      from,
      to
    );
    expect(expected).toBe(60);
    expect(calculateMonitoringCoverage(15, expected)).toBe(25);
    expect(
      calculateExpectedChecks({ enabled: false, intervalSeconds: 60, createdAt }, from, to)
    ).toBeNull();
  });

  it("marks stale active monitors as unknown and paused monitors as paused", () => {
    const now = new Date("2026-12-25T12:10:00Z");
    expect(getEffectiveDisplayStatus({ enabled: false, status: "up", lastCheckAt: now }, now)).toBe(
      "paused"
    );
    expect(
      getEffectiveDisplayStatus({ enabled: true, status: "pending", lastCheckAt: null }, now)
    ).toBe("pending");
    expect(
      getEffectiveDisplayStatus(
        {
          enabled: true,
          status: "up",
          intervalSeconds: 60,
          lastCheckAt: new Date("2026-12-25T12:00:00Z")
        },
        now
      )
    ).toBe("unknown");
  });
});
