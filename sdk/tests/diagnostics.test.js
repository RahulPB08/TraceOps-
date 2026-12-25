import { describe, expect, it, vi } from "vitest";
import { createTraceOps, SDK_VERSION } from "../src/index.js";
import { DiagnosticCounters, createInstanceIdentity } from "../src/diagnostics.js";
import { HealthReporter, deriveHealthEndpoint } from "../src/healthReporter.js";
import { EventQueue } from "../src/collector.js";
import { HttpTransport } from "../src/transport.js";

function assertAccountingInvariant(stats) {
  expect(stats.eventsCollected).toBe(
    stats.eventsDelivered + stats.eventsDropped + stats.queuedEvents + stats.inFlightEvents
  );
}

describe("SDK diagnostics & health reporting", () => {
  it("generates unique UUID instance identities without host metadata", () => {
    const first = createInstanceIdentity({ serviceName: "orders" });
    const second = createInstanceIdentity({ serviceName: "orders" });

    expect(first.instanceId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    );
    expect(first.instanceId).not.toBe(second.instanceId);
    expect(first.sdkVersion).toBe(SDK_VERSION);
    expect(Object.keys(first).sort()).toEqual([
      "instanceId",
      "sdkVersion",
      "serviceName",
      "startedAt"
    ]);
  });

  it("maintains the event accounting invariant across overflow, delivery, partial ack, rejection, and shutdown", async () => {
    const identity = createInstanceIdentity({ serviceName: "inventory" });
    const diagnostics = new DiagnosticCounters({ identity, queueCapacity: 3 });

    const fetchImpl = vi
      .fn()
      // Batch 1: partial acceptance (1 accepted + 1 duplicate out of 3)
      .mockResolvedValueOnce({
        ok: true,
        status: 202,
        json: async () => ({ data: { accepted: 1, duplicates: 1, total: 3 } })
      })
      // Batch 2: permanent 400 rejection
      .mockResolvedValueOnce({
        ok: false,
        status: 400,
        json: async () => ({})
      });

    const transport = new HttpTransport({
      endpoint: "http://traceops.test/api/v1/ingest",
      apiKey: "to_live_secret_value",
      maxRetries: 1,
      baseBackoffMs: 0,
      fetchImpl,
      diagnostics
    });

    const queue = new EventQueue({
      transport,
      batchSize: 10,
      flushInterval: 0,
      maxQueueSize: 3,
      diagnostics
    });

    // Enqueue 4 events into capacity-3 queue (no auto-flush yet) -> 1 queueOverflow drop
    queue.enqueue({ eventId: "e1" });
    queue.enqueue({ eventId: "e2" });
    queue.enqueue({ eventId: "e3" });
    queue.enqueue({ eventId: "e4" });
    await queue.flush();

    let stats = queue.getStats();
    assertAccountingInvariant(stats);
    expect(stats.eventsCollected).toBe(4);
    expect(stats.eventsDelivered).toBe(2);
    expect(stats.eventsDropped).toBe(2);
    expect(stats.droppedByReason.queueOverflow).toBe(1);
    expect(stats.droppedByReason.permanentRejection).toBe(1);
    expect(stats.maxObservedQueueSize).toBe(3);

    // Next batch permanently rejected with 400
    queue.enqueue({ eventId: "e5" });
    queue.enqueue({ eventId: "e6" });
    queue.enqueue({ eventId: "e7" });
    await queue.flush();

    stats = queue.getStats();
    assertAccountingInvariant(stats);
    expect(stats.eventsDropped).toBe(5);
    expect(stats.droppedByReason.permanentRejection).toBe(4);
    expect(stats.httpRejections).toBe(1);
    expect(stats.consecutiveFailures).toBe(1);

    // Trigger shutdown drop when maxDrainRounds = 0
    queue.enqueue({ eventId: "e8" });
    stats = await queue.shutdown({ maxDrainRounds: 0 });
    assertAccountingInvariant(stats);
    expect(stats.droppedByReason.shutdownTimeout).toBe(1);
    expect(stats.queuedEvents).toBe(0);
  });

  it("tracks retry exhaustion, timeouts, and network failures accurately", async () => {
    const identity = createInstanceIdentity({ serviceName: "payments" });
    const diagnostics = new DiagnosticCounters({ identity, queueCapacity: 10 });

    const abortErr = new Error("aborted");
    abortErr.name = "AbortError";

    const fetchImpl = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("network down"))
      .mockRejectedValueOnce(abortErr);

    const transport = new HttpTransport({
      endpoint: "http://traceops.test/api/v1/ingest",
      apiKey: "to_live_secret_value",
      maxRetries: 1,
      baseBackoffMs: 0,
      fetchImpl,
      diagnostics
    });

    const queue = new EventQueue({
      transport,
      batchSize: 10,
      flushInterval: 0,
      maxQueueSize: 10,
      diagnostics
    });

    queue.enqueue({ eventId: "e1" });
    await queue.flush();

    const stats = queue.getStats();
    assertAccountingInvariant(stats);
    expect(stats.retryAttempts).toBe(1);
    expect(stats.networkFailures).toBe(1);
    expect(stats.timeouts).toBe(1);
    expect(stats.failedBatches).toBe(1);
    expect(stats.droppedByReason.retryExhausted).toBe(1);
  });

  it("returns an immutable snapshot without leaking API keys or queued payloads", () => {
    const monitor = createTraceOps({
      apiKey: "to_live_super_secret",
      serviceName: "checkout",
      endpoint: "http://traceops.test/api/v1/ingest",
      flushInterval: 60000,
      diagnostics: { enabled: false },
      fetchImpl: vi.fn()
    });

    const snap = monitor.getStats();
    const serialized = JSON.stringify(snap);
    expect(serialized).not.toContain("to_live_super_secret");
    expect(snap).not.toHaveProperty("queue");
    expect(snap).not.toHaveProperty("apiKey");

    snap.droppedByReason.queueOverflow = 999;
    expect(monitor.getStats().droppedByReason.queueOverflow).toBe(0);

    return monitor.shutdown();
  });

  it("derives the health endpoint cleanly", () => {
    expect(deriveHealthEndpoint("http://localhost:4000/api/v1/ingest")).toBe(
      "http://localhost:4000/api/v1/ingest/sdk-health"
    );
    expect(deriveHealthEndpoint("http://localhost:4000/api/v1/ingest/?foo=bar")).toBe(
      "http://localhost:4000/api/v1/ingest/sdk-health"
    );
    expect(deriveHealthEndpoint("not-a-url")).toBeNull();
  });

  it("preserves sequence number across retries, prevents overlapping reports, and throttles errors", async () => {
    const identity = createInstanceIdentity({ serviceName: "gateway" });
    const diagnostics = new DiagnosticCounters({ identity, queueCapacity: 100 });
    const sentBodies = [];
    const onError = vi.fn();

    let resolveFirst;
    const fetchImpl = vi
      .fn()
      // First report attempt 1 -> 503 transient failure, attempt 2 -> 200 OK
      .mockImplementationOnce(async (_url, opts) => {
        sentBodies.push(JSON.parse(opts.body));
        return { ok: false, status: 503 };
      })
      .mockImplementationOnce(async (_url, opts) => {
        sentBodies.push(JSON.parse(opts.body));
        return { ok: true, status: 200 };
      })
      // Overlapping report test
      .mockImplementationOnce(
        (_url, opts) =>
          new Promise((resolve) => {
            sentBodies.push(JSON.parse(opts.body));
            resolveFirst = () => resolve({ ok: true, status: 200 });
          })
      )
      // Shutdown final report
      .mockImplementationOnce(async (_url, opts) => {
        sentBodies.push(JSON.parse(opts.body));
        return { ok: true, status: 200 };
      });

    const reporter = new HealthReporter({
      endpoint: "http://traceops.test/api/v1/ingest/sdk-health",
      apiKey: "to_live_key",
      getSnapshot: () => diagnostics.snapshot(),
      retryBackoffMs: 0,
      fetchImpl,
      onReportSuccess: () => diagnostics.recordHealthReportSuccess(),
      onError
    });

    const first = await reporter.sendReport();
    expect(first).toMatchObject({ ok: true, sequence: 1, attempts: 2 });
    expect(sentBodies[0].sequence).toBe(1);
    expect(sentBodies[1].sequence).toBe(1);
    expect(diagnostics.lastHealthReportAt).not.toBeNull();

    // Concurrent calls share the same in-flight promise
    const p1 = reporter.sendReport();
    const p2 = reporter.sendReport();
    expect(p1).toBe(p2);
    resolveFirst();
    const second = await p1;
    expect(second.sequence).toBe(2);

    // Shutdown sends a final cumulative snapshot with isShutdown = true
    const finalRes = await reporter.shutdown();
    expect(finalRes).toMatchObject({ ok: true, sequence: 3 });
    expect(sentBodies[3].isShutdown).toBe(true);
    expect(onError).not.toHaveBeenCalled();
  });

  it("throttles repeated diagnostic error callbacks and respects disabled mode", async () => {
    const identity = createInstanceIdentity({ serviceName: "worker" });
    const diagnostics = new DiagnosticCounters({ identity, queueCapacity: 100 });
    const onError = vi.fn();

    const reporter = new HealthReporter({
      endpoint: "http://traceops.test/api/v1/ingest/sdk-health",
      apiKey: "to_live_key",
      getSnapshot: () => diagnostics.snapshot(),
      retryBackoffMs: 0,
      fetchImpl: vi.fn().mockResolvedValue({ ok: false, status: 401 }),
      onError
    });

    await reporter.sendReport();
    await reporter.sendReport();
    expect(onError).toHaveBeenCalledTimes(1);

    const disabledReporter = new HealthReporter({
      endpoint: "http://traceops.test/api/v1/ingest/sdk-health",
      apiKey: "to_live_key",
      getSnapshot: () => diagnostics.snapshot(),
      enabled: false,
      fetchImpl: vi.fn()
    });
    const skipped = await disabledReporter.sendReport();
    expect(skipped).toEqual({ ok: false, skipped: true });
  });
});
