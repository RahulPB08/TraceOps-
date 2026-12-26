import { describe, expect, it } from "vitest";
import {
  formatSseEvent,
  formatSseComment,
  sanitizeSseField
} from "../../src/realtime/sseSerializer.js";
import { createEventDispatcher } from "../../src/realtime/eventDispatcher.js";
import { createConnectionManager } from "../../src/realtime/connectionManager.js";
import { REALTIME_EVENT_TYPES } from "../../src/realtime/eventTypes.js";

function makeFakeResponse() {
  const chunks = [];
  return {
    chunks,
    writableLength: 0,
    writableEnded: false,
    destroyed: false,
    write(chunk) {
      chunks.push(chunk);
      return true;
    },
    end() {
      this.writableEnded = true;
    }
  };
}

describe("SSE serializer", () => {
  it("frames valid SSE events, strips newline injection, and rejects oversized payloads", () => {
    expect(sanitizeSseField("abc\r\nevent:evil\n")).toBe("abcevent:evil");

    const frame = formatSseEvent({
      id: "id\n1",
      type: "incident.created",
      projectId: "proj-1",
      data: { severity: "critical" }
    });
    expect(frame.startsWith("id: id1\nevent: incident.created\ndata: ")).toBe(true);
    expect(frame.endsWith("\n\n")).toBe(true);

    expect(formatSseComment("heartbeat")).toBe(": heartbeat\n\n");

    expect(() =>
      formatSseEvent({
        id: "big",
        type: "telemetry.batch_ingested",
        projectId: "p1",
        data: { blob: "x".repeat(40000) }
      })
    ).toThrow(RangeError);
  });
});

describe("eventDispatcher", () => {
  it("validates event types and isolates failing listeners asynchronously", async () => {
    const dispatcher = createEventDispatcher();
    const received = [];

    dispatcher.subscribe(() => {
      throw new Error("boom");
    });
    dispatcher.subscribe((evt) => received.push(evt));

    expect(dispatcher.publish({ type: "unknown.event", projectId: "p1" })).toBeNull();
    const published = dispatcher.publish({
      type: REALTIME_EVENT_TYPES.METRICS_INVALIDATED,
      projectId: "p1",
      data: { acceptedCount: 5 }
    });
    expect(published).not.toBeNull();

    await new Promise((r) => setImmediate(r));
    expect(received).toHaveLength(1);
    expect(received[0].type).toBe(REALTIME_EVENT_TYPES.METRICS_INVALIDATED);
  });
});

describe("connectionManager", () => {
  it("enforces limits, isolates projects, disconnects slow clients, and shuts down cleanly", () => {
    const mgr = createConnectionManager({
      maxPerUser: 2,
      maxPerProject: 2,
      maxTotal: 3,
      heartbeatIntervalMs: 0,
      maxPendingBytes: 10
    });

    const r1 = makeFakeResponse();
    const r2 = makeFakeResponse();
    const r3 = makeFakeResponse();

    const c1 = mgr.registerConnection({ projectId: "p1", userId: "u1", response: r1 });
    const c2 = mgr.registerConnection({ projectId: "p1", userId: "u2", response: r2 });
    const c3 = mgr.registerConnection({ projectId: "p1", userId: "u3", response: r3 });
    expect(c1.ok).toBe(true);
    expect(c2.ok).toBe(true);
    expect(c3.ok).toBe(false);
    expect(c3.status).toBe(429);

    // Project isolation: p2 broadcast does not touch p1
    expect(
      mgr.broadcastToProject({
        id: "e0",
        type: REALTIME_EVENT_TYPES.METRICS_INVALIDATED,
        projectId: "p2",
        data: {}
      })
    ).toBe(0);

    // Simulate slow client backpressure on r2
    r2.writableLength = 100;
    const delivered = mgr.broadcastToProject({
      id: "e1",
      type: REALTIME_EVENT_TYPES.METRICS_INVALIDATED,
      projectId: "p1",
      data: {}
    });
    expect(delivered).toBe(1);
    expect(r2.writableEnded).toBe(true);
    expect(mgr.getDiagnostics().slowClientsDisconnected).toBe(1);

    // Idempotent cleanup & graceful shutdown
    c1.cleanup();
    c1.cleanup();
    expect(mgr.getDiagnostics().activeConnections).toBe(0);

    mgr.shutdown();
    const rejected = mgr.registerConnection({
      projectId: "p1",
      userId: "u1",
      response: makeFakeResponse()
    });
    expect(rejected.ok).toBe(false);
    expect(rejected.status).toBe(503);
  });

  it("evicts the oldest connection for the same user instead of returning 429 (UI-2)", () => {
    const mgr = createConnectionManager({
      maxPerUser: 2,
      maxPerProject: 2,
      maxTotal: 2,
      heartbeatIntervalMs: 0
    });

    const r1 = makeFakeResponse();
    const r2 = makeFakeResponse();
    const r3 = makeFakeResponse();

    const c1 = mgr.registerConnection({ projectId: "p1", userId: "u1", response: r1 });
    const c2 = mgr.registerConnection({ projectId: "p1", userId: "u1", response: r2 });
    const c3 = mgr.registerConnection({ projectId: "p1", userId: "u1", response: r3 });

    expect(c1.ok).toBe(true);
    expect(c2.ok).toBe(true);
    expect(c3.ok).toBe(true);
    expect(r1.writableEnded).toBe(true);
    expect(r2.writableEnded).toBe(false);
    expect(r3.writableEnded).toBe(false);
    expect(mgr.getDiagnostics().activeConnections).toBe(2);
  });
});
