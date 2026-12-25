import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { connectTestDb, clearTestDb, disconnectTestDb } from "../helpers/testDb.js";

/**
 * Independent hand-calculated dataset (20 events within the last 10 minutes).
 *
 * Durations (ms): [10, 20, 30, 40, 50, 60, 70, 80, 90, 100,
 *                  110, 120, 130, 140, 150, 160, 170, 180, 190, 200]
 *   Sum = 20 * 210 / 2 = 2100
 *   Average latency = 2100 / 20 = 105 ms
 *   Exact nearest-rank P95 (ceil(0.95 * 20) = 19th value) = 190 ms
 *
 * Status codes & outcomes:
 *   - 12 × 200 completed (api-gateway GET /api/users: 5, order-service POST /api/orders: 7)
 *   -  2 × 302 completed (api-gateway GET /api/login: 2)
 *   -  2 × 404 completed (api-gateway GET /unmatched: 2)
 *   -  2 × 500 completed (order-service POST /api/orders: 2)
 *   -  1 × 200 aborted   (api-gateway GET /api/users: 1) — must NOT count as successful
 *   -  1 × 0   aborted   (api-gateway GET /api/users: 1) — belongs in "other" bucket
 *
 * Hand-calculated overview totals:
 *   totalRequests       = 20
 *   successfulRequests  = 12 + 2 = 14 (excludes both aborted events)
 *   clientErrors        = 2
 *   serverErrors        = 2
 *   abortedRequests     = 2
 *   serverErrorRate     = (2 / 20) * 100 = 10%
 *   activeEndpoints     = 4 (GET /api/users, GET /api/login, GET /unmatched, POST /api/orders)
 *   statusDistribution  = 2xx: 13 (12 completed + 1 aborted 200), 3xx: 2, 4xx: 2, 5xx: 2, other: 1
 *                         Total across buckets = 13 + 2 + 2 + 2 + 1 = 20
 *
 * Hand-calculated POST /api/orders endpoint totals (9 events):
 *   durations = [120, 130, 140, 150, 160, 170, 180, 190, 200]
 *   sum = 1440, avgLatencyMs = 1440 / 9 = 160 ms
 *   P95 (ceil(0.95 * 9) = ceil(8.55) = 9th value) = 200 ms
 *   serverErrors = 2, serverErrorRate = (2 / 9) * 100 = 22.22%
 */

async function createUserAndProject(app) {
  const regRes = await request(app).post("/api/v1/auth/register").send({
    name: "Accuracy Auditor",
    email: "accuracy@example.com",
    password: "Password123!"
  });
  const token = regRes.body.data.token;

  const projectRes = await request(app)
    .post("/api/v1/projects")
    .set("Authorization", `Bearer ${token}`)
    .send({ name: "Hand-Calculated Project" });

  return {
    token,
    project: projectRes.body.data.project,
    apiKey: projectRes.body.data.apiKey
  };
}

function buildDataset(baseTimeMs) {
  const specs = [
    // 5 × api-gateway GET /api/users 200 completed (10..50)
    {
      serviceName: "api-gateway",
      method: "GET",
      route: "/api/users",
      statusCode: 200,
      outcome: "completed",
      durationMs: 10
    },
    {
      serviceName: "api-gateway",
      method: "GET",
      route: "/api/users",
      statusCode: 200,
      outcome: "completed",
      durationMs: 20
    },
    {
      serviceName: "api-gateway",
      method: "GET",
      route: "/api/users",
      statusCode: 200,
      outcome: "completed",
      durationMs: 30
    },
    {
      serviceName: "api-gateway",
      method: "GET",
      route: "/api/users",
      statusCode: 200,
      outcome: "completed",
      durationMs: 40
    },
    {
      serviceName: "api-gateway",
      method: "GET",
      route: "/api/users",
      statusCode: 200,
      outcome: "completed",
      durationMs: 50
    },
    // 2 × api-gateway GET /api/login 302 completed (60..70)
    {
      serviceName: "api-gateway",
      method: "GET",
      route: "/api/login",
      statusCode: 302,
      outcome: "completed",
      durationMs: 60
    },
    {
      serviceName: "api-gateway",
      method: "GET",
      route: "/api/login",
      statusCode: 302,
      outcome: "completed",
      durationMs: 70
    },
    // 2 × api-gateway GET /unmatched 404 completed (80..90)
    {
      serviceName: "api-gateway",
      method: "GET",
      route: "/unmatched",
      statusCode: 404,
      outcome: "completed",
      durationMs: 80
    },
    {
      serviceName: "api-gateway",
      method: "GET",
      route: "/unmatched",
      statusCode: 404,
      outcome: "completed",
      durationMs: 90
    },
    // 2 × api-gateway GET /api/users aborted (100 with status 200, 110 with status 0)
    {
      serviceName: "api-gateway",
      method: "GET",
      route: "/api/users",
      statusCode: 200,
      outcome: "aborted",
      durationMs: 100
    },
    {
      serviceName: "api-gateway",
      method: "GET",
      route: "/api/users",
      statusCode: 0,
      outcome: "aborted",
      durationMs: 110
    },
    // 7 × order-service POST /api/orders 200 completed (120..180)
    {
      serviceName: "order-service",
      method: "POST",
      route: "/api/orders",
      statusCode: 200,
      outcome: "completed",
      durationMs: 120
    },
    {
      serviceName: "order-service",
      method: "POST",
      route: "/api/orders",
      statusCode: 200,
      outcome: "completed",
      durationMs: 130
    },
    {
      serviceName: "order-service",
      method: "POST",
      route: "/api/orders",
      statusCode: 200,
      outcome: "completed",
      durationMs: 140
    },
    {
      serviceName: "order-service",
      method: "POST",
      route: "/api/orders",
      statusCode: 200,
      outcome: "completed",
      durationMs: 150
    },
    {
      serviceName: "order-service",
      method: "POST",
      route: "/api/orders",
      statusCode: 200,
      outcome: "completed",
      durationMs: 160
    },
    {
      serviceName: "order-service",
      method: "POST",
      route: "/api/orders",
      statusCode: 200,
      outcome: "completed",
      durationMs: 170
    },
    {
      serviceName: "order-service",
      method: "POST",
      route: "/api/orders",
      statusCode: 200,
      outcome: "completed",
      durationMs: 180
    },
    // 2 × order-service POST /api/orders 500 completed (190..200)
    {
      serviceName: "order-service",
      method: "POST",
      route: "/api/orders",
      statusCode: 500,
      outcome: "completed",
      durationMs: 190
    },
    {
      serviceName: "order-service",
      method: "POST",
      route: "/api/orders",
      statusCode: 500,
      outcome: "completed",
      durationMs: 200
    }
  ];

  return specs.map((spec, idx) => {
    const startedMs = baseTimeMs - (20 - idx) * 15000;
    return {
      eventId: `acc-evt-${idx + 1}`,
      requestId: `acc-req-${idx + 1}`,
      traceId: String(idx + 1).padStart(32, "0"),
      spanId: String(idx + 1).padStart(16, "a"),
      parentSpanId: null,
      ...spec,
      isError: spec.statusCode >= 500,
      startedAt: new Date(startedMs).toISOString(),
      completedAt: new Date(startedMs + spec.durationMs).toISOString()
    };
  });
}

describe("Analytics accuracy against hand-calculated 20-event dataset", () => {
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

  it("matches every hand-calculated KPI, distribution bucket, timeseries sum, endpoint stat, and error rate", async () => {
    const { token, project, apiKey } = await createUserAndProject(app);
    const events = buildDataset(Date.now());

    await request(app).post("/api/v1/ingest").set("x-api-key", apiKey).send({ events }).expect(202);

    // 1. Overview KPIs & status distribution
    const ovRes = await request(app)
      .get(`/api/v1/projects/${project.id}/overview?range=15m`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    expect(ovRes.body.data.metrics).toEqual({
      totalRequests: 20,
      avgLatencyMs: 105,
      p95LatencyMs: 190,
      successfulRequests: 14,
      clientErrors: 2,
      serverErrors: 2,
      abortedRequests: 2,
      serverErrorRate: 10,
      activeEndpoints: 4
    });

    expect(ovRes.body.data.statusDistribution).toEqual([
      { bucket: "2xx", count: 13 },
      { bucket: "3xx", count: 2 },
      { bucket: "4xx", count: 2 },
      { bucket: "5xx", count: 2 },
      { bucket: "other", count: 1 }
    ]);
    const distSum = ovRes.body.data.statusDistribution.reduce((acc, b) => acc + b.count, 0);
    expect(distSum).toBe(20);
    expect(ovRes.body.data.services).toEqual(["api-gateway", "order-service"]);

    // 2. Timeseries buckets sum exactly to 20 requests, 2 server errors, 2 client errors
    const tsRes = await request(app)
      .get(`/api/v1/projects/${project.id}/timeseries?range=15m`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    const tsTotals = tsRes.body.data.points.reduce(
      (acc, p) => ({
        requests: acc.requests + p.requestCount,
        errors: acc.errors + p.errorCount,
        clientErrors: acc.clientErrors + p.clientErrorCount
      }),
      { requests: 0, errors: 0, clientErrors: 0 }
    );
    expect(tsTotals).toEqual({ requests: 20, errors: 2, clientErrors: 2 });

    // 3. Per-endpoint stats for POST /api/orders (9 events)
    const epRes = await request(app)
      .get(`/api/v1/projects/${project.id}/endpoints?range=15m&sortBy=avgLatencyMs&order=desc`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    expect(epRes.body.data.endpoints[0]).toMatchObject({
      method: "POST",
      route: "/api/orders",
      totalRequests: 9,
      avgLatencyMs: 160,
      p95LatencyMs: 200,
      serverErrors: 2,
      clientErrors: 0,
      serverErrorRate: 22.22,
      services: ["order-service"]
    });

    // 4. Error grouping matches only the 2 HTTP 500s (4xx excluded)
    const errRes = await request(app)
      .get(`/api/v1/projects/${project.id}/errors?range=15m`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    expect(errRes.body.data.errors).toHaveLength(1);
    expect(errRes.body.data.errors[0]).toMatchObject({
      serviceName: "order-service",
      method: "POST",
      route: "/api/orders",
      statusCode: 500,
      frequency: 2,
      totalRequests: 9,
      errorRate: 22.22
    });
  });
});
