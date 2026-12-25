import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { connectTestDb, clearTestDb, disconnectTestDb } from "../helpers/testDb.js";

async function setupProject(app, email = "alice@example.com", name = "Mesh") {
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

function makeSpan({
  traceId,
  spanId,
  parentSpanId = null,
  serviceName,
  method = "POST",
  route = "/api/orders",
  statusCode = 200,
  startMs,
  durationMs = 50
}) {
  return {
    eventId: `evt-${traceId.slice(0, 4)}-${spanId}`,
    requestId: `req-${traceId.slice(0, 4)}-${spanId}`,
    traceId,
    spanId,
    parentSpanId,
    traceFlags: "01",
    serviceName,
    method,
    route,
    statusCode,
    durationMs,
    outcome: "completed",
    startedAt: new Date(startMs).toISOString(),
    completedAt: new Date(startMs + durationMs).toISOString()
  };
}

describe("Runtime Service Dependency Mapping APIs", () => {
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

  it("returns empty graph cleanly when project has no events", async () => {
    const { token, project } = await setupProject(app);

    const res = await request(app)
      .get(`/api/v1/projects/${project.id}/dependencies?range=1h`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.nodes).toEqual([]);
    expect(res.body.data.edges).toEqual([]);
    expect(res.body.data.summary.totalServices).toBe(0);
    expect(res.body.data.metadata.truncated).toBe(false);
  });

  it("discovers nodes, directed edges, service details, dependency details, and resolves boundary parents", async () => {
    const { token, project, apiKey } = await setupProject(app);
    const now = Date.now();
    const trace1 = "1".repeat(32);
    const traceBoundary = "2".repeat(32);

    await request(app)
      .post("/api/v1/ingest")
      .set("x-api-key", apiKey)
      .send({
        events: [
          makeSpan({
            traceId: trace1,
            spanId: "1111111111111111",
            serviceName: "api-gateway",
            startMs: now - 60000,
            durationMs: 250
          }),
          makeSpan({
            traceId: trace1,
            spanId: "2222222222222222",
            parentSpanId: "1111111111111111",
            serviceName: "order-service",
            startMs: now - 59900,
            durationMs: 200
          }),
          makeSpan({
            traceId: trace1,
            spanId: "3333333333333333",
            parentSpanId: "2222222222222222",
            serviceName: "inventory-service",
            route: "/api/inventory/check",
            startMs: now - 59800,
            durationMs: 120
          }),
          makeSpan({
            traceId: trace1,
            spanId: "4444444444444444",
            parentSpanId: "2222222222222222",
            serviceName: "payment-service",
            route: "/api/payments/charge",
            statusCode: 500,
            startMs: now - 59700,
            durationMs: 90
          }),
          // Boundary trace: parent started 2 hours ago (outside 15m window), child started 1m ago.
          makeSpan({
            traceId: traceBoundary,
            spanId: "aaaa111111111111",
            serviceName: "order-service",
            startMs: now - 2 * 60 * 60 * 1000,
            durationMs: 300
          }),
          makeSpan({
            traceId: traceBoundary,
            spanId: "bbbb222222222222",
            parentSpanId: "aaaa111111111111",
            serviceName: "inventory-service",
            route: "/api/inventory/check",
            startMs: now - 60000,
            durationMs: 80
          })
        ]
      })
      .expect(202);

    const graphRes = await request(app)
      .get(`/api/v1/projects/${project.id}/dependencies?range=15m`)
      .set("Authorization", `Bearer ${token}`);

    expect(graphRes.status).toBe(200);
    expect(graphRes.body.data.edges.map((e) => e.id)).toEqual([
      "api-gateway->order-service",
      "order-service->inventory-service",
      "order-service->payment-service"
    ]);
    expect(graphRes.body.data.summary.unresolvedRelationships).toBe(0);
    const invEdge = graphRes.body.data.edges.find(
      (e) => e.id === "order-service->inventory-service"
    );
    expect(invEdge.requestCount).toBe(2);
    expect(invEdge.averageLatencyMs).toBe(100);

    // Service details endpoint
    const svcRes = await request(app)
      .get(`/api/v1/projects/${project.id}/services/order-service?range=15m`)
      .set("Authorization", `Bearer ${token}`);
    expect(svcRes.status).toBe(200);
    expect(svcRes.body.data.service.serviceName).toBe("order-service");
    expect(svcRes.body.data.incomingDependencies).toHaveLength(1);
    expect(svcRes.body.data.outgoingDependencies).toHaveLength(2);
    expect(svcRes.body.data.topEndpoints.length).toBeGreaterThanOrEqual(1);

    // Dependency details endpoint
    const depRes = await request(app)
      .get(
        `/api/v1/projects/${project.id}/dependencies/details?source=order-service&target=inventory-service&range=15m`
      )
      .set("Authorization", `Bearer ${token}`);
    expect(depRes.status).toBe(200);
    expect(depRes.body.data.requestCount).toBe(2);
    expect(depRes.body.data.latencyLabel).toBe("Downstream processing latency");
    expect(depRes.body.data.relatedTraceIds).toContain(trace1);
    expect(depRes.body.data.relatedTraceIds).toContain(traceBoundary);
  });

  it("enforces auth, validation, 404s, and cross-project isolation", async () => {
    const alice = await setupProject(app, "alice@example.com", "Alice");
    const bob = await setupProject(app, "bob@example.com", "Bob");

    await request(app).get(`/api/v1/projects/${alice.project.id}/dependencies`).expect(401);
    await request(app)
      .get(`/api/v1/projects/${alice.project.id}/dependencies`)
      .set("Authorization", `Bearer ${bob.token}`)
      .expect(403);
    await request(app)
      .get(`/api/v1/projects/${alice.project.id}/services/unknown-svc`)
      .set("Authorization", `Bearer ${alice.token}`)
      .expect(404);
    await request(app)
      .get(`/api/v1/projects/${alice.project.id}/dependencies/details?source=a&target=b`)
      .set("Authorization", `Bearer ${alice.token}`)
      .expect(404);
    await request(app)
      .get(
        `/api/v1/projects/${alice.project.id}/dependencies?from=2026-12-25T12:00:00Z&to=2026-12-25T11:00:00Z`
      )
      .set("Authorization", `Bearer ${alice.token}`)
      .expect(400);
    await request(app)
      .get(`/api/v1/projects/${alice.project.id}/dependencies?from=2026-12-25T12:00:00Z`)
      .set("Authorization", `Bearer ${alice.token}`)
      .expect(400);
  });
});
