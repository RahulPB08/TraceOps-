import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { connectTestDb, clearTestDb, disconnectTestDb } from "../helpers/testDb.js";

async function setupProject(app, email = "alice@example.com", name = "Shop") {
  const regRes = await request(app).post("/api/v1/auth/register").send({
    name: "User",
    email,
    password: "Password123!"
  });
  const token = regRes.body.data.token;
  const projRes = await request(app)
    .post("/api/v1/projects")
    .set("Authorization", `Bearer ${token}`)
    .send({ name });
  return { token, project: projRes.body.data.project, apiKey: projRes.body.data.apiKey };
}

function makeSnapshot(overrides = {}) {
  const nowIso = new Date().toISOString();
  return {
    instanceId: "550e8400-e29b-41d4-a716-446655440001",
    sequence: 1,
    serviceName: "order-service",
    sdkVersion: "0.1.0",
    startedAt: nowIso,
    reportedAt: nowIso,
    reportIntervalMs: 60000,
    isShutdown: false,
    counters: {
      eventsCollected: 100,
      eventsDelivered: 95,
      eventsDropped: 2,
      queuedEvents: 3,
      inFlightEvents: 0,
      batchAttempts: 5,
      successfulBatches: 5,
      failedBatches: 0,
      retryAttempts: 0,
      timeouts: 0,
      networkFailures: 0,
      httpRejections: 0,
      consecutiveFailures: 0
    },
    droppedByReason: {
      queueOverflow: 1,
      retryExhausted: 1,
      permanentRejection: 0,
      shutdownTimeout: 0
    },
    queue: {
      capacity: 1000,
      maxObservedSize: 25
    },
    timestamps: {
      lastCollectedAt: nowIso,
      lastSuccessfulDeliveryAt: nowIso,
      lastFailedDeliveryAt: null,
      lastFlushAt: nowIso
    },
    ...overrides
  };
}

describe("SDK Health Monitoring APIs", () => {
  const app = createApp();

  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  afterAll(async () => {
    await disconnectTestDb();
  });

  it("ingests snapshots with sequence guard, prevents project spoofing, and returns overview/list/detail", async () => {
    const alice = await setupProject(app, "alice@example.com", "Alice");
    const bob = await setupProject(app, "bob@example.com", "Bob");

    // Attempt to spoof bob's projectId in body — must be stripped and stored under alice's project.
    const res1 = await request(app)
      .post("/api/v1/ingest/sdk-health")
      .set("x-api-key", alice.apiKey)
      .send({
        ...makeSnapshot({ sequence: 2 }),
        projectId: bob.project.id
      });
    expect(res1.status).toBe(202);
    expect(res1.body.data.status).toBe("accepted");

    // Duplicate sequence is ignored.
    const dupRes = await request(app)
      .post("/api/v1/ingest/sdk-health")
      .set("x-api-key", alice.apiKey)
      .send(makeSnapshot({ sequence: 2 }));
    expect(dupRes.status).toBe(202);
    expect(dupRes.body.data.status).toBe("ignored_stale");

    // Older sequence is ignored.
    const staleRes = await request(app)
      .post("/api/v1/ingest/sdk-health")
      .set("x-api-key", alice.apiKey)
      .send(makeSnapshot({ sequence: 1 }));
    expect(staleRes.status).toBe(202);
    expect(staleRes.body.data.status).toBe("ignored_stale");

    // Newer sequence updates counters.
    const newerRes = await request(app)
      .post("/api/v1/ingest/sdk-health")
      .set("x-api-key", alice.apiKey)
      .send(
        makeSnapshot({
          sequence: 3,
          counters: {
            ...makeSnapshot().counters,
            eventsCollected: 200,
            eventsDelivered: 190,
            eventsDropped: 10,
            queuedEvents: 0,
            consecutiveFailures: 3
          }
        })
      );
    expect(newerRes.status).toBe(202);
    expect(newerRes.body.data.status).toBe("accepted");

    // Bob cannot see Alice's instance.
    const bobOverview = await request(app)
      .get(`/api/v1/projects/${bob.project.id}/sdk-health/overview`)
      .set("Authorization", `Bearer ${bob.token}`);
    expect(bobOverview.status).toBe(200);
    expect(bobOverview.body.data.totalInstances).toBe(0);

    // Bob cannot access Alice's project directly.
    await request(app)
      .get(`/api/v1/projects/${alice.project.id}/sdk-health/overview`)
      .set("Authorization", `Bearer ${bob.token}`)
      .expect(403);

    // Alice's API key cannot access dashboard read APIs.
    await request(app)
      .get(`/api/v1/projects/${alice.project.id}/sdk-health/overview`)
      .set("x-api-key", alice.apiKey)
      .expect(401);

    // Alice overview reflects latest sequence 3.
    const overviewRes = await request(app)
      .get(`/api/v1/projects/${alice.project.id}/sdk-health/overview`)
      .set("Authorization", `Bearer ${alice.token}`);
    expect(overviewRes.status).toBe(200);
    expect(overviewRes.body.data.scopeLabel).toBe("lifetime_cumulative");
    expect(overviewRes.body.data.totalInstances).toBe(1);
    expect(overviewRes.body.data.degradedInstances).toBe(1);
    expect(overviewRes.body.data.hasReliabilityRisk).toBe(true);
    expect(overviewRes.body.data.counters.eventsCollected).toBe(200);
    expect(overviewRes.body.data.metrics.eventDropRatePercent).toBe(5);

    // List & filter
    const listRes = await request(app)
      .get(`/api/v1/projects/${alice.project.id}/sdk-health/instances?healthStatus=degraded`)
      .set("Authorization", `Bearer ${alice.token}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.items).toHaveLength(1);
    expect(listRes.body.data.items[0].lastSequence).toBe(3);

    // Instance detail
    const detailRes = await request(app)
      .get(
        `/api/v1/projects/${alice.project.id}/sdk-health/instances/550e8400-e29b-41d4-a716-446655440001`
      )
      .set("Authorization", `Bearer ${alice.token}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.metrics.accountingGap).toBe(0);
    expect(detailRes.body.data.healthReasons.length).toBeGreaterThan(0);

    // Missing instance -> 404
    await request(app)
      .get(`/api/v1/projects/${alice.project.id}/sdk-health/instances/550e8400-missing-0000`)
      .set("Authorization", `Bearer ${alice.token}`)
      .expect(404);
  });

  it("validates payloads and requires API key on ingestion", async () => {
    const { apiKey } = await setupProject(app);

    await request(app).post("/api/v1/ingest/sdk-health").send(makeSnapshot()).expect(401);

    // Negative counter rejected
    await request(app)
      .post("/api/v1/ingest/sdk-health")
      .set("x-api-key", apiKey)
      .send(
        makeSnapshot({
          counters: { ...makeSnapshot().counters, eventsDropped: -1 }
        })
      )
      .expect(400);

    // maxObservedSize > capacity rejected
    await request(app)
      .post("/api/v1/ingest/sdk-health")
      .set("x-api-key", apiKey)
      .send(makeSnapshot({ queue: { capacity: 10, maxObservedSize: 20 } }))
      .expect(400);
  });

  it("attaches separate sdkHealth summary to Service Map nodes without changing app healthStatus", async () => {
    const { token, project, apiKey } = await setupProject(app);
    const now = Date.now();

    await request(app)
      .post("/api/v1/ingest")
      .set("x-api-key", apiKey)
      .send({
        events: [
          {
            eventId: "evt-1",
            requestId: "req-1",
            traceId: "a".repeat(32),
            spanId: "1".repeat(16),
            parentSpanId: null,
            traceFlags: "01",
            serviceName: "order-service",
            method: "GET",
            route: "/api/orders",
            statusCode: 200,
            durationMs: 25,
            outcome: "completed",
            startedAt: new Date(now - 1000).toISOString(),
            completedAt: new Date(now - 975).toISOString()
          }
        ]
      })
      .expect(202);

    await request(app)
      .post("/api/v1/ingest/sdk-health")
      .set("x-api-key", apiKey)
      .send(
        makeSnapshot({
          serviceName: "order-service",
          counters: { ...makeSnapshot().counters, consecutiveFailures: 6 }
        })
      )
      .expect(202);

    const depRes = await request(app)
      .get(`/api/v1/projects/${project.id}/dependencies?range=1h`)
      .set("Authorization", `Bearer ${token}`);
    expect(depRes.status).toBe(200);
    const node = depRes.body.data.nodes.find((n) => n.serviceName === "order-service");
    expect(node.healthStatus).toBe("unknown"); // Application health untouched (only 1 req < 20)
    expect(node.sdkHealth.status).toBe("critical");
    expect(node.sdkHealth.criticalInstances).toBe(1);
  });
});
