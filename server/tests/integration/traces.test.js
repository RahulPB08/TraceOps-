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

function makeSpan({
  traceId,
  spanId,
  parentSpanId = null,
  serviceName,
  method = "POST",
  route = "/api/orders",
  statusCode = 200,
  startMs,
  durationMs
}) {
  return {
    eventId: `evt-${spanId}`,
    requestId: `req-${spanId}`,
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

describe("Traces Explorer & Reconstruction APIs", () => {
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

  it("lists trace summaries with pagination, filtering, search, and sorting", async () => {
    const { token, project, apiKey } = await setupProject(app);
    const now = Date.now() - 60000;

    const traceOk = "1".repeat(32);
    const traceErr = "2".repeat(32);

    await request(app)
      .post("/api/v1/ingest")
      .set("x-api-key", apiKey)
      .send({
        events: [
          makeSpan({
            traceId: traceOk,
            spanId: "a1".padEnd(16, "0"),
            serviceName: "api-gateway",
            startMs: now,
            durationMs: 120
          }),
          makeSpan({
            traceId: traceOk,
            spanId: "a2".padEnd(16, "0"),
            parentSpanId: "a1".padEnd(16, "0"),
            serviceName: "order-service",
            startMs: now + 20,
            durationMs: 80
          }),
          makeSpan({
            traceId: traceErr,
            spanId: "b1".padEnd(16, "0"),
            serviceName: "api-gateway",
            statusCode: 502,
            startMs: now + 5000,
            durationMs: 600
          }),
          makeSpan({
            traceId: traceErr,
            spanId: "b2".padEnd(16, "0"),
            parentSpanId: "b1".padEnd(16, "0"),
            serviceName: "payment-service",
            statusCode: 500,
            startMs: now + 5050,
            durationMs: 500
          })
        ]
      })
      .expect(202);

    const all = await request(app)
      .get(`/api/v1/projects/${project.id}/traces?range=1h&sortBy=totalDurationMs&order=desc`)
      .set("Authorization", `Bearer ${token}`);
    expect(all.status).toBe(200);
    expect(all.body.data.pagination.totalItems).toBe(2);
    expect(all.body.data.items[0].traceId).toBe(traceErr);
    expect(all.body.data.items[0].totalDurationMs).toBe(600);
    expect(all.body.data.items[0].serviceCount).toBe(2);
    expect(all.body.data.items[0].failedSpanCount).toBe(2);
    expect(all.body.data.items[0].hasError).toBe(true);

    const failedOnly = await request(app)
      .get(`/api/v1/projects/${project.id}/traces?range=1h&failed=true`)
      .set("Authorization", `Bearer ${token}`);
    expect(failedOnly.body.data.items).toHaveLength(1);
    expect(failedOnly.body.data.items[0].traceId).toBe(traceErr);

    const byService = await request(app)
      .get(`/api/v1/projects/${project.id}/traces?range=1h&service=order-service`)
      .set("Authorization", `Bearer ${token}`);
    expect(byService.body.data.items).toHaveLength(1);
    expect(byService.body.data.items[0].traceId).toBe(traceOk);

    const byDuration = await request(app)
      .get(`/api/v1/projects/${project.id}/traces?range=1h&minDurationMs=300`)
      .set("Authorization", `Bearer ${token}`);
    expect(byDuration.body.data.items).toHaveLength(1);
    expect(byDuration.body.data.items[0].traceId).toBe(traceErr);

    const bySearch = await request(app)
      .get(`/api/v1/projects/${project.id}/traces?range=1h&search=11111111`)
      .set("Authorization", `Bearer ${token}`);
    expect(bySearch.body.data.items).toHaveLength(1);
    expect(bySearch.body.data.items[0].traceId).toBe(traceOk);

    const detail = await request(app)
      .get(`/api/v1/projects/${project.id}/traces/${traceErr}`)
      .set("Authorization", `Bearer ${token}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.failedSpanCount).toBe(2);
    expect(detail.body.data.serviceCount).toBe(2);
    expect(detail.body.data.spans[0].depth).toBe(0);
    expect(detail.body.data.spans[1].depth).toBe(1);
    expect(detail.body.data.spans[0].traceFlags).toBe("01");
  });

  it("enforces auth, validation, and cross-project isolation on trace list endpoint", async () => {
    const alice = await setupProject(app, "alice@example.com", "Alice");
    const bob = await setupProject(app, "bob@example.com", "Bob");

    await request(app).get(`/api/v1/projects/${alice.project.id}/traces`).expect(401);
    await request(app)
      .get(`/api/v1/projects/${alice.project.id}/traces`)
      .set("Authorization", `Bearer ${bob.token}`)
      .expect(403);
    await request(app)
      .get(`/api/v1/projects/${alice.project.id}/traces?minDurationMs=-10`)
      .set("Authorization", `Bearer ${alice.token}`)
      .expect(400);
  });
});
