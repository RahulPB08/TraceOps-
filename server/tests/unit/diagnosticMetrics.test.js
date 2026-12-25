import { describe, expect, it } from "vitest";
import {
  calculateDeliveryCoverage,
  calculateFinalizedSuccessRate,
  calculateEventDropRate,
  calculateQueueUtilization,
  calculateBatchSuccessRate,
  computeDerivedMetrics
} from "../../src/utils/diagnosticMetrics.js";
import {
  classifySdkHealth,
  classifySdkHealthWithReasons,
  getStaleThresholdMs
} from "../../src/services/sdkHealthClassification.service.js";

describe("diagnosticMetrics", () => {
  it("guards divide-by-zero by returning null", () => {
    expect(calculateDeliveryCoverage(0, 0)).toBeNull();
    expect(calculateFinalizedSuccessRate(0, 0)).toBeNull();
    expect(calculateEventDropRate(0, 0)).toBeNull();
    expect(calculateQueueUtilization(10, 0)).toBeNull();
    expect(calculateBatchSuccessRate(0, 0)).toBeNull();
  });

  it("calculates derived percentages and accounting gap accurately", () => {
    const derived = computeDerivedMetrics(
      {
        eventsCollected: 100,
        eventsDelivered: 80,
        eventsDropped: 10,
        queuedEvents: 7,
        inFlightEvents: 3,
        batchAttempts: 10,
        successfulBatches: 9
      },
      { capacity: 50 }
    );

    expect(derived.deliveryCoveragePercent).toBe(80);
    expect(derived.finalizedSuccessRatePercent).toBe(88.89);
    expect(derived.eventDropRatePercent).toBe(10);
    expect(derived.queueUtilizationPercent).toBe(14);
    expect(derived.batchSuccessRatePercent).toBe(90);
    expect(derived.accountingGap).toBe(0);
  });
});

describe("sdkHealthClassification", () => {
  const now = new Date("2026-12-25T12:00:00Z");

  const baseInstance = {
    lastSeenAt: new Date("2026-12-25T11:59:30Z"),
    reportIntervalMs: 60000,
    shutdownReportedAt: null,
    counters: {
      eventsCollected: 100,
      eventsDelivered: 99,
      eventsDropped: 1,
      queuedEvents: 10,
      consecutiveFailures: 0
    },
    queue: { capacity: 100 }
  };

  it("classifies healthy, degraded, critical, stale, stopped, and unknown with critical precedence", () => {
    expect(classifySdkHealth(null, now)).toBe("unknown");
    expect(classifySdkHealth(baseInstance, now)).toBe("healthy");

    // Degraded: queue >= 70%
    expect(
      classifySdkHealth(
        {
          ...baseInstance,
          counters: { ...baseInstance.counters, queuedEvents: 75 }
        },
        now
      )
    ).toBe("degraded");

    // Critical takes precedence over warning conditions
    const critical = classifySdkHealthWithReasons(
      {
        ...baseInstance,
        counters: {
          ...baseInstance.counters,
          queuedEvents: 75,
          consecutiveFailures: 5
        }
      },
      now
    );
    expect(critical.status).toBe("critical");
    expect(critical.reasons[0]).toContain("5 consecutive batch failures");

    // Stale threshold: max(60000 * 3, 60000) + 30000 = 210000ms
    expect(getStaleThresholdMs(60000)).toBe(210000);
    expect(
      classifySdkHealth(
        {
          ...baseInstance,
          lastSeenAt: new Date(now.getTime() - 220000)
        },
        now
      )
    ).toBe("stale");

    // Graceful shutdown is classified as stopped, not stale
    expect(
      classifySdkHealth(
        {
          ...baseInstance,
          lastSeenAt: new Date(now.getTime() - 600000),
          shutdownReportedAt: new Date(now.getTime() - 600000)
        },
        now
      )
    ).toBe("stopped");
  });
});
