import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { connectTestDb, clearTestDb, disconnectTestDb } from "../helpers/testDb.js";

async function setupProject(app, email = "alice@example.com", name = "Orders API") {
  const regRes = await request(app).post("/api/v1/auth/register").send({
    name: "User",
    email,
    password: "Password123!"
  });
  const token = regRes.body.data.token;

  const projectRes = await request(app)
    .post("/api/v1/projects")
    .set("Authorization", `Bearer ${token}`)
    .send({ name });

  return {
    token,
    project: projectRes.body.data.project,
    apiKey: projectRes.body.data.apiKey
  };
}

function makeEvent(overrides = {}) {
  const startedAt = overrides.startedAt || new Date().toISOString();
  const durationMs = overrides.durationMs ?? 50;
  const completedAt =
    overrides.completedAt || new Date(new Date(startedAt).getTime() + durationMs).toISOString();

  return {
    eventId: `evt-${Math.random().toString(36).slice(2)}`,
    requestId: `req-${Math.random().toString(36).slice(2)}`,
    traceId: overrides.traceId || "a".repeat(32),
    spanId: overrides.spanId || Math.random().toString(16).slice(2, 18).padEnd(16, "0"),
    parentSpanId: overrides.parentSpanId ?? null,
    serviceName: "order-service",
    method: "GET",
    route: "/api/orders/:id",
    statusCode: 200,
    durationMs,
    outcome: "completed",
    startedAt,
    completedAt,
    ...overrides
  };
}

describe("Analytics, Explorer & Trace APIs", () => {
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

  it("returns zeroed metrics cleanly when a project has no events", async () => {
    const { token, project } = await setupProject(app);

    const [ov, ts, ep, er, rq] = await Promise.all([
      request(app)
        .get(`/api/v1/projects/${project.id}/overview?range=1h`)
        .set("Authorization", `Bearer ${token}`),
      request(app)
        .get(`/api/v1/projects/${project.id}/timeseries?range=15m`)
        .set("Authorization", `Bearer ${token}`),
      request(app)
        .get(`/api/v1/projects/${project.id}/endpoints`)
        .set("Authorization", `Bearer ${token}`),
      request(app)
        .get(`/api/v1/projects/${project.id}/errors`)
        .set("Authorization", `Bearer ${token}`),
      request(app)
        .get(`/api/v1/projects/${project.id}/requests`)
        .set("Authorization", `Bearer ${token}`)
    ]);

    expect(ov.status).toBe(200);
    expect(ov.body.data.metrics.totalRequests).toBe(0);
    expect(ov.body.data.metrics.serverErrorRate).toBe(0);
    expect(ov.body.data.metrics.p95LatencyMs).toBe(0);
    expect(ov.body.data.statusDistribution).toHaveLength(4);

    expect(ts.status).toBe(200);
    expect(ts.body.data.points.length).toBeGreaterThan(10);
    expect(ep.body.data.endpoints).toEqual([]);
    expect(er.body.data.errors).toEqual([]);
    expect(rq.body.data.items).toEqual([]);
    expect(rq.body.data.pagination.totalPages).toBe(0);
  });

  it("computes accurate overview metrics, P95, status distribution, and timeseries buckets", async () => {
    const { token, project, apiKey } = await setupProject(app);
    const now = Date.now();
    const events = [
      makeEvent({
        statusCode: 200,
        durationMs: 20,
        startedAt: new Date(now - 2 * 60000).toISOString()
      }),
      makeEvent({
        statusCode: 201,
        method: "POST",
        route: "/api/orders",
        durationMs: 40,
        startedAt: new Date(now - 2 * 60000).toISOString()
      }),
      makeEvent({
        statusCode: 404,
        route: "/unmatched",
        durationMs: 10,
        startedAt: new Date(now - 1 * 60000).toISOString()
      }),
      makeEvent({
        statusCode: 500,
        serviceName: "billing-service",
        route: "/api/pay",
        durationMs: 300,
        startedAt: new Date(now - 1 * 60000).toISOString()
      }),
      makeEvent({
        statusCode: 0,
        outcome: "aborted",
        durationMs: 30,
        startedAt: new Date(now - 30000).toISOString()
      })
    ];

    await request(app).post("/api/v1/ingest").set("x-api-key", apiKey).send({ events }).expect(202);

    const ov = await request(app)
      .get(`/api/v1/projects/${project.id}/overview?range=15m`)
      .set("Authorization", `Bearer ${token}`);

    expect(ov.status).toBe(200);
    const { metrics, statusDistribution, services } = ov.body.data;
    expect(metrics.totalRequests).toBe(5);
    expect(metrics.avgLatencyMs).toBe(80);
    expect(metrics.p95LatencyMs).toBe(300);
    expect(metrics.successfulRequests).toBe(2);
    expect(metrics.clientErrors).toBe(1);
    expect(metrics.serverErrors).toBe(1);
    expect(metrics.abortedRequests).toBe(1);
    expect(metrics.serverErrorRate).toBe(20);
    expect(metrics.activeEndpoints).toBe(4);
    expect(services).toEqual(["billing-service", "order-service"]);
    expect(statusDistribution).toEqual([
      { bucket: "2xx", count: 2 },
      { bucket: "3xx", count: 0 },
      { bucket: "4xx", count: 1 },
      { bucket: "5xx", count: 1 },
      { bucket: "other", count: 1 }
    ]);

    const ts = await request(app)
      .get(`/api/v1/projects/${project.id}/timeseries?range=15m`)
      .set("Authorization", `Bearer ${token}`);
    expect(ts.status).toBe(200);
    const summed = ts.body.data.points.reduce((sum, p) => sum + p.requestCount, 0);
    expect(summed).toBe(5);
  });

  it("groups endpoint analytics and server errors accurately (excluding 4xx from errors)", async () => {
    const { token, project, apiKey } = await setupProject(app);
    const now = Date.now();
    const events = [
      makeEvent({
        method: "GET",
        route: "/api/slow",
        statusCode: 200,
        durationMs: 400,
        startedAt: new Date(now - 60000).toISOString()
      }),
      makeEvent({
        method: "GET",
        route: "/api/slow",
        statusCode: 200,
        durationMs: 600,
        startedAt: new Date(now - 50000).toISOString()
      }),
      makeEvent({
        method: "GET",
        route: "/api/fail",
        statusCode: 200,
        durationMs: 20,
        startedAt: new Date(now - 40000).toISOString()
      }),
      makeEvent({
        method: "GET",
        route: "/api/fail",
        statusCode: 500,
        durationMs: 30,
        startedAt: new Date(now - 30000).toISOString(),
        requestId: "req-fail-1"
      }),
      makeEvent({
        method: "GET",
        route: "/api/notfound",
        statusCode: 404,
        durationMs: 5,
        startedAt: new Date(now - 20000).toISOString()
      })
    ];

    await request(app).post("/api/v1/ingest").set("x-api-key", apiKey).send({ events }).expect(202);

    const epRes = await request(app)
      .get(`/api/v1/projects/${project.id}/endpoints?range=1h&sortBy=avgLatencyMs&order=desc`)
      .set("Authorization", `Bearer ${token}`);
    expect(epRes.status).toBe(200);
    expect(epRes.body.data.endpoints[0].route).toBe("/api/slow");
    expect(epRes.body.data.endpoints[0].avgLatencyMs).toBe(500);
    expect(epRes.body.data.endpoints[0].p95LatencyMs).toBe(600);

    const errRes = await request(app)
      .get(`/api/v1/projects/${project.id}/errors?range=1h`)
      .set("Authorization", `Bearer ${token}`);
    expect(errRes.status).toBe(200);
    expect(errRes.body.data.errors).toHaveLength(1);
    expect(errRes.body.data.errors[0]).toMatchObject({
      serviceName: "order-service",
      method: "GET",
      route: "/api/fail",
      statusCode: 500,
      frequency: 1,
      totalRequests: 2,
      errorRate: 50
    });
    expect(errRes.body.data.errors[0].sampleRequestIds).toContain("req-fail-1");
  });

  it("supports backend pagination, search, filtering, sorting, and safe regex escaping in request explorer", async () => {
    const { token, project, apiKey } = await setupProject(app);
    const now = Date.now();
    const events = [
      makeEvent({
        requestId: "r1",
        route: "/api/products",
        method: "GET",
        statusCode: 200,
        durationMs: 10,
        startedAt: new Date(now - 5000).toISOString()
      }),
      makeEvent({
        requestId: "r2",
        route: "/api/products/:id",
        method: "GET",
        statusCode: 404,
        durationMs: 20,
        startedAt: new Date(now - 4000).toISOString()
      }),
      makeEvent({
        requestId: "r3",
        route: "/api/orders",
        method: "POST",
        statusCode: 500,
        durationMs: 500,
        startedAt: new Date(now - 3000).toISOString()
      })
    ];

    await request(app).post("/api/v1/ingest").set("x-api-key", apiKey).send({ events }).expect(202);

    const page1 = await request(app)
      .get(
        `/api/v1/projects/${project.id}/requests?range=1h&page=1&limit=2&sortBy=durationMs&order=desc`
      )
      .set("Authorization", `Bearer ${token}`);
    expect(page1.status).toBe(200);
    expect(page1.body.data.items).toHaveLength(2);
    expect(page1.body.data.items[0].requestId).toBe("r3");
    expect(page1.body.data.pagination).toEqual({
      page: 1,
      limit: 2,
      totalItems: 3,
      totalPages: 2
    });

    const filtered = await request(app)
      .get(`/api/v1/projects/${project.id}/requests?range=1h&search=products&status=4xx`)
      .set("Authorization", `Bearer ${token}`);
    expect(filtered.body.data.items).toHaveLength(1);
    expect(filtered.body.data.items[0].requestId).toBe("r2");

    // Regex special characters must be treated literally (no 500 or full match).
    const safeRegex = await request(app)
      .get(
        `/api/v1/projects/${project.id}/requests?range=1h&search=${encodeURIComponent(".*(invalid[")}`
      )
      .set("Authorization", `Bearer ${token}`);
    expect(safeRegex.status).toBe(200);
    expect(safeRegex.body.data.items).toHaveLength(0);
  });

  it("returns request details, correlated trace spans, and enforces strict project isolation", async () => {
    const alice = await setupProject(app, "alice@example.com", "Alice App");
    const bob = await setupProject(app, "bob@example.com", "Bob App");

    const traceId = "f".repeat(32);
    const t0 = Date.now() - 10000;
    const events = [
      makeEvent({
        requestId: "req-gw",
        traceId,
        spanId: "1".repeat(16),
        parentSpanId: null,
        serviceName: "api-gateway",
        route: "/api/checkout",
        durationMs: 250,
        startedAt: new Date(t0).toISOString(),
        completedAt: new Date(t0 + 250).toISOString()
      }),
      makeEvent({
        requestId: "req-ord",
        traceId,
        spanId: "2".repeat(16),
        parentSpanId: "1".repeat(16),
        serviceName: "order-service",
        route: "/internal/orders",
        durationMs: 120,
        startedAt: new Date(t0 + 50).toISOString(),
        completedAt: new Date(t0 + 170).toISOString()
      })
    ];

    await request(app)
      .post("/api/v1/ingest")
      .set("x-api-key", alice.apiKey)
      .send({ events })
      .expect(202);

    const detail = await request(app)
      .get(`/api/v1/projects/${alice.project.id}/requests/req-ord`)
      .set("Authorization", `Bearer ${alice.token}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.spanCount).toBe(2);
    expect(detail.body.data.request.parentSpanId).toBe("1".repeat(16));

    const trace = await request(app)
      .get(`/api/v1/projects/${alice.project.id}/traces/${traceId}`)
      .set("Authorization", `Bearer ${alice.token}`);
    expect(trace.status).toBe(200);
    expect(trace.body.data.spanCount).toBe(2);
    expect(trace.body.data.totalDurationMs).toBe(250);
    expect(trace.body.data.spans[0].offsetMs).toBe(0);
    expect(trace.body.data.spans[1].offsetMs).toBe(50);

    // Bob cannot access Alice's analytics, requests, or traces.
    await request(app)
      .get(`/api/v1/projects/${alice.project.id}/overview`)
      .set("Authorization", `Bearer ${bob.token}`)
      .expect(403);
    await request(app)
      .get(`/api/v1/projects/${alice.project.id}/requests/req-ord`)
      .set("Authorization", `Bearer ${bob.token}`)
      .expect(403);
    await request(app)
      .get(`/api/v1/projects/${alice.project.id}/traces/${traceId}`)
      .set("Authorization", `Bearer ${bob.token}`)
      .expect(403);
  });

  it("resolves request detail by eventId when spans share a requestId (BUG-001)", async () => {
    const { token, project, apiKey } = await setupProject(app, "detail@example.com", "Detail");
    const now = Date.now();
    const mk = (eventId, serviceName, offset) => ({
      eventId,
      requestId: "shared-req",
      traceId: "c".repeat(32),
      spanId: eventId
        .replace(/[^a-f0-9]/gi, "")
        .padEnd(16, "0")
        .slice(0, 16),
      serviceName,
      method: "GET",
      route: `/${serviceName}`,
      statusCode: 200,
      durationMs: 5,
      outcome: "completed",
      startedAt: new Date(now - 5000 + offset).toISOString(),
      completedAt: new Date(now - 4990 + offset).toISOString()
    });

    await request(app)
      .post("/api/v1/ingest")
      .set("x-api-key", apiKey)
      .send({ events: [mk("evt-gateway", "gateway", 0), mk("evt-inventory", "inventory", 20)] })
      .expect(202);

    const byEventId = await request(app)
      .get(`/api/v1/projects/${project.id}/requests/evt-gateway`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    expect(byEventId.body.data.request.serviceName).toBe("gateway");

    // Fallback by shared requestId still works for legacy links.
    const byRequestId = await request(app)
      .get(`/api/v1/projects/${project.id}/requests/shared-req`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    expect(byRequestId.body.data.request.serviceName).toBe("inventory");
  });
});
