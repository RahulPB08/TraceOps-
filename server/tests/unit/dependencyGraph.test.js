import { describe, it, expect } from "vitest";
import { buildDependencyGraph, summarizeGraph } from "../../src/utils/dependencyGraph.js";
import { classifyServiceHealth } from "../../src/services/serviceHealth.service.js";

function span({
  traceId = "a".repeat(32),
  spanId,
  parentSpanId = null,
  serviceName,
  statusCode = 200,
  durationMs = 50,
  startedAt = "2026-12-25T10:00:00.000Z"
}) {
  return {
    eventId: `evt-${traceId.slice(0, 4)}-${spanId}`,
    traceId,
    spanId,
    parentSpanId,
    serviceName,
    statusCode,
    durationMs,
    startedAt
  };
}

describe("classifyServiceHealth", () => {
  it("returns unknown below minimum sample size and applies critical before warning boundaries", () => {
    expect(classifyServiceHealth({ requestCount: 0, errorRate: 0, p95LatencyMs: 0 })).toBe(
      "unknown"
    );
    expect(classifyServiceHealth({ requestCount: 19, errorRate: 50, p95LatencyMs: 5000 })).toBe(
      "unknown"
    );
    expect(classifyServiceHealth({ requestCount: 20, errorRate: 4.99, p95LatencyMs: 999 })).toBe(
      "healthy"
    );
    expect(classifyServiceHealth({ requestCount: 20, errorRate: 5, p95LatencyMs: 100 })).toBe(
      "warning"
    );
    expect(classifyServiceHealth({ requestCount: 20, errorRate: 0, p95LatencyMs: 1000 })).toBe(
      "warning"
    );
    expect(classifyServiceHealth({ requestCount: 20, errorRate: 10, p95LatencyMs: 100 })).toBe(
      "critical"
    );
    expect(classifyServiceHealth({ requestCount: 20, errorRate: 0, p95LatencyMs: 2000 })).toBe(
      "critical"
    );
    // Critical overrides warning when both metrics cross thresholds.
    expect(classifyServiceHealth({ requestCount: 20, errorRate: 6, p95LatencyMs: 2500 })).toBe(
      "critical"
    );
    expect(classifyServiceHealth({ requestCount: 25, errorRate: 0, p95LatencyMs: NaN })).toBe(
      "healthy"
    );
  });
});

describe("buildDependencyGraph", () => {
  it("extracts directed edges from parent-child spans, ignores siblings & self-edges, handles out-of-order", () => {
    const spans = [
      // Out-of-order children before parent
      span({ spanId: "s3", parentSpanId: "s2", serviceName: "inventory-service", durationMs: 120 }),
      span({
        spanId: "s4",
        parentSpanId: "s2",
        serviceName: "payment-service",
        statusCode: 500,
        durationMs: 200
      }),
      // Same-service internal span should be ignored as an edge
      span({ spanId: "s2b", parentSpanId: "s2", serviceName: "order-service", durationMs: 10 }),
      span({ spanId: "s2", parentSpanId: "s1", serviceName: "order-service", durationMs: 300 }),
      span({ spanId: "s1", parentSpanId: null, serviceName: "api-gateway", durationMs: 350 }),
      // Isolated service with no edges
      span({
        traceId: "b".repeat(32),
        spanId: "s9",
        parentSpanId: null,
        serviceName: "metrics-worker",
        durationMs: 25
      })
    ];

    const { nodes, edges, unresolvedRelationships } = buildDependencyGraph({ spans });

    expect(unresolvedRelationships).toBe(0);
    expect(nodes.map((n) => n.serviceName)).toEqual([
      "api-gateway",
      "inventory-service",
      "metrics-worker",
      "order-service",
      "payment-service"
    ]);

    expect(edges.map((e) => e.id)).toEqual([
      "api-gateway->order-service",
      "order-service->inventory-service",
      "order-service->payment-service"
    ]);

    // Sibling services (inventory and payment) must never have an inferred edge.
    expect(edges.find((e) => e.id === "inventory-service->payment-service")).toBeUndefined();

    const payEdge = edges.find((e) => e.id === "order-service->payment-service");
    expect(payEdge.failedRequests).toBe(1);
    expect(payEdge.errorRate).toBe(100);
    expect(payEdge.averageLatencyMs).toBe(200);

    const summary = summarizeGraph(nodes, edges, unresolvedRelationships);
    expect(summary.totalServices).toBe(5);
    expect(summary.totalDependencies).toBe(3);
  });

  it("keeps bidirectional edges separate, handles cycles, and avoids cross-trace spanId collisions", () => {
    const spans = [
      // Trace A: alpha -> beta -> alpha (cycle)
      span({ traceId: "a".repeat(32), spanId: "1", parentSpanId: null, serviceName: "alpha" }),
      span({ traceId: "a".repeat(32), spanId: "2", parentSpanId: "1", serviceName: "beta" }),
      span({ traceId: "a".repeat(32), spanId: "3", parentSpanId: "2", serviceName: "alpha" }),
      // Trace B: same spanId "1" belongs to gamma (must never match Trace A!)
      span({ traceId: "b".repeat(32), spanId: "1", parentSpanId: null, serviceName: "gamma" }),
      span({ traceId: "b".repeat(32), spanId: "9", parentSpanId: "1", serviceName: "delta" }),
      // Duplicate event must not double-count
      span({ traceId: "b".repeat(32), spanId: "9", parentSpanId: "1", serviceName: "delta" })
    ];

    const { nodes, edges } = buildDependencyGraph({ spans });

    expect(edges.map((e) => e.id)).toEqual(["alpha->beta", "beta->alpha", "gamma->delta"]);
    const delta = nodes.find((n) => n.serviceName === "delta");
    expect(delta.requestCount).toBe(1);
  });

  it("counts unresolved parents without fabricating edges and resolves external boundary parents", () => {
    const spans = [
      span({ spanId: "child-ok", parentSpanId: "ext-parent", serviceName: "order-service" }),
      span({ spanId: "child-missing", parentSpanId: "ghost-span", serviceName: "payment-service" })
    ];
    const externalParents = [
      span({ spanId: "ext-parent", parentSpanId: null, serviceName: "api-gateway" })
    ];

    const { edges, unresolvedRelationships } = buildDependencyGraph({ spans, externalParents });

    expect(edges.map((e) => e.id)).toEqual(["api-gateway->order-service"]);
    expect(unresolvedRelationships).toBe(1);
  });
});
