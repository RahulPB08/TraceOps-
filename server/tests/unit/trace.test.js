import { describe, it, expect } from "vitest";
import { reconstructTrace } from "../../src/services/trace.service.js";

function span(overrides = {}) {
  const startMs = overrides.startMs ?? 1700000000000;
  const durationMs = overrides.durationMs ?? 100;
  return {
    eventId: `evt-${overrides.spanId || "s1"}`,
    requestId: `req-${overrides.spanId || "s1"}`,
    traceId: "a".repeat(32),
    spanId: "1111111111111111",
    parentSpanId: null,
    traceFlags: "01",
    serviceName: "api-gateway",
    method: "POST",
    route: "/api/orders",
    statusCode: 201,
    durationMs,
    isError: false,
    outcome: "completed",
    startedAt: new Date(startMs).toISOString(),
    completedAt: new Date(startMs + durationMs).toISOString(),
    ...overrides
  };
}

describe("reconstructTrace", () => {
  it("reconstructs out-of-order parent-child trees with parallel children and non-summed duration", () => {
    const t0 = 1700000000000;
    const raw = [
      // Intentionally supply deepest spans first
      span({
        spanId: "4444444444444444",
        parentSpanId: "2222222222222222",
        serviceName: "payment-service",
        startMs: t0 + 80,
        durationMs: 120
      }),
      span({
        spanId: "3333333333333333",
        parentSpanId: "2222222222222222",
        serviceName: "inventory-service",
        startMs: t0 + 80,
        durationMs: 200
      }),
      span({
        spanId: "2222222222222222",
        parentSpanId: "1111111111111111",
        serviceName: "order-service",
        startMs: t0 + 30,
        durationMs: 300
      }),
      span({
        spanId: "1111111111111111",
        parentSpanId: null,
        serviceName: "api-gateway",
        startMs: t0,
        durationMs: 350
      })
    ];

    const trace = reconstructTrace(raw, "a".repeat(32));

    expect(trace.spanCount).toBe(4);
    expect(trace.serviceCount).toBe(4);
    // Earliest start (t0) to latest end (t0+350), NOT 350+300+200+120=970
    expect(trace.totalDurationMs).toBe(350);
    expect(trace.outcome).toBe("ok");
    expect(trace.hasCycles).toBe(false);
    expect(trace.missingParents).toEqual([]);
    expect(trace.rootSpan.serviceName).toBe("api-gateway");
    expect(trace.slowestSpan.serviceName).toBe("api-gateway");

    expect(trace.spans.map((s) => [s.serviceName, s.depth, s.offsetMs, s.childrenCount])).toEqual([
      ["api-gateway", 0, 0, 1],
      ["order-service", 1, 30, 2],
      ["inventory-service", 2, 80, 0],
      ["payment-service", 2, 80, 0]
    ]);
  });

  it("handles missing parents, incomplete outcome, and multiple roots cleanly", () => {
    const t0 = 1700000000000;
    const trace = reconstructTrace(
      [
        span({
          spanId: "2222222222222222",
          parentSpanId: "9999999999999999",
          serviceName: "order-service",
          startMs: t0 + 20,
          durationMs: 100
        }),
        span({
          spanId: "3333333333333333",
          parentSpanId: null,
          serviceName: "audit-service",
          startMs: t0,
          durationMs: 40
        })
      ],
      "b".repeat(32)
    );

    expect(trace.spanCount).toBe(2);
    expect(trace.outcome).toBe("incomplete");
    expect(trace.missingParents).toEqual([
      {
        spanId: "2222222222222222",
        missingParentSpanId: "9999999999999999",
        serviceName: "order-service"
      }
    ]);
    expect(trace.spans.find((s) => s.spanId === "2222222222222222").unresolvedParent).toBe(true);
  });

  it("breaks cyclic parent-child relationships safely without infinite recursion", () => {
    const t0 = 1700000000000;
    const trace = reconstructTrace(
      [
        span({
          spanId: "1111111111111111",
          parentSpanId: "2222222222222222",
          serviceName: "svc-a",
          startMs: t0,
          durationMs: 50
        }),
        span({
          spanId: "2222222222222222",
          parentSpanId: "1111111111111111",
          serviceName: "svc-b",
          startMs: t0 + 10,
          durationMs: 40
        })
      ],
      "c".repeat(32)
    );

    expect(trace.spanCount).toBe(2);
    expect(trace.hasCycles).toBe(true);
  });

  it("counts failed spans and marks trace outcome as error", () => {
    const t0 = 1700000000000;
    const trace = reconstructTrace(
      [
        span({ spanId: "1111111111111111", parentSpanId: null, statusCode: 502, startMs: t0 }),
        span({
          spanId: "2222222222222222",
          parentSpanId: "1111111111111111",
          statusCode: 500,
          startMs: t0 + 10
        })
      ],
      "d".repeat(32)
    );

    expect(trace.failedSpanCount).toBe(2);
    expect(trace.outcome).toBe("error");
  });
});
