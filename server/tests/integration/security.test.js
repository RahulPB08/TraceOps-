import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { RequestEvent } from "../../src/models/RequestEvent.js";
import { connectTestDb, clearTestDb, disconnectTestDb } from "../helpers/testDb.js";

async function setupUserAndProject(app) {
  const regRes = await request(app).post("/api/v1/auth/register").send({
    name: "Security Tester",
    email: "sec@example.com",
    password: "Password123!"
  });
  const token = regRes.body.data.token;

  const projectRes = await request(app)
    .post("/api/v1/projects")
    .set("Authorization", `Bearer ${token}`)
    .send({ name: "Hardening App" });

  return {
    token,
    project: projectRes.body.data.project,
    apiKey: projectRes.body.data.apiKey
  };
}

describe("Security & Hardening integration", () => {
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

  it("handles malformed JSON cleanly with 400 INVALID_JSON", async () => {
    const res = await request(app)
      .post("/api/v1/auth/login")
      .set("Content-Type", "application/json")
      .send("{bad json");

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe("INVALID_JSON");
  });

  it("rejects oversized ingestion payloads with 413 and oversized batches with 400", async () => {
    const { apiKey } = await setupUserAndProject(app);

    const oversized = await request(app)
      .post("/api/v1/ingest")
      .set("x-api-key", apiKey)
      .set("Content-Type", "application/json")
      .send(JSON.stringify({ events: [], pad: "x".repeat(300 * 1024) }));
    expect(oversized.status).toBe(413);
    expect(oversized.body.error.code).toBe("PAYLOAD_TOO_LARGE");

    const now = new Date().toISOString();
    const tooMany = Array.from({ length: 101 }, (_, i) => ({
      eventId: `evt-${i}`,
      requestId: `req-${i}`,
      traceId: "a".repeat(32),
      spanId: "b".repeat(16),
      serviceName: "svc",
      method: "GET",
      route: "/api/test",
      statusCode: 200,
      durationMs: 5,
      outcome: "completed",
      startedAt: now,
      completedAt: now
    }));

    const batchRes = await request(app)
      .post("/api/v1/ingest")
      .set("x-api-key", apiKey)
      .send({ events: tooMany });
    expect(batchRes.status).toBe(400);
    expect(batchRes.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("rejects NoSQL operator payloads on auth and query routes", async () => {
    const { token, project } = await setupUserAndProject(app);

    const loginAttempt = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: { $ne: null }, password: { $ne: null } });
    expect(loginAttempt.status).toBe(400);

    const queryAttempt = await request(app)
      .get(`/api/v1/projects/${project.id}/requests?method[$ne]=GET`)
      .set("Authorization", `Bearer ${token}`);
    expect(queryAttempt.status).toBe(400);
  });

  it("rejects unauthenticated access on all analytics and trace routes", async () => {
    const fakeId = "507f1f77bcf86cd799439011";
    const paths = [
      `/api/v1/projects/${fakeId}/overview`,
      `/api/v1/projects/${fakeId}/timeseries`,
      `/api/v1/projects/${fakeId}/endpoints`,
      `/api/v1/projects/${fakeId}/errors`,
      `/api/v1/projects/${fakeId}/requests`,
      `/api/v1/projects/${fakeId}/requests/req-1`,
      `/api/v1/projects/${fakeId}/traces/${"a".repeat(32)}`
    ];

    for (const path of paths) {
      const res = await request(app).get(path);
      expect(res.status).toBe(401);
    }
  });

  it("cascade-deletes monitoring events when a project is deleted", async () => {
    const { token, project, apiKey } = await setupUserAndProject(app);
    const now = new Date().toISOString();

    await request(app)
      .post("/api/v1/ingest")
      .set("x-api-key", apiKey)
      .send({
        events: [
          {
            eventId: "evt-cascade-1",
            requestId: "req-cascade-1",
            traceId: "c".repeat(32),
            spanId: "d".repeat(16),
            serviceName: "svc",
            method: "GET",
            route: "/api/items",
            statusCode: 200,
            durationMs: 12,
            outcome: "completed",
            startedAt: now,
            completedAt: now
          }
        ]
      })
      .expect(202);

    expect(await RequestEvent.countDocuments({ projectId: project.id })).toBe(1);

    await request(app)
      .delete(`/api/v1/projects/${project.id}`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    expect(await RequestEvent.countDocuments({ projectId: project.id })).toBe(0);
  });

  it("isolates ingestion and SSE stream from the global dashboard rate limiter", async () => {
    const fakeId = "507f1f77bcf86cd799439011";

    // Dashboard route carries global RateLimit-Limit header (default 300 in non-test).
    const dashboardRes = await request(app).get(`/api/v1/projects/${fakeId}/overview`);
    expect(dashboardRes.headers["ratelimit-limit"]).toBeDefined();
    const globalLimit = dashboardRes.headers["ratelimit-limit"];

    // SSE stream skips the global dashboard rate limiter entirely.
    const sseRes = await request(app).get(`/api/v1/projects/${fakeId}/events/stream`);
    expect(sseRes.headers["ratelimit-limit"]).toBeUndefined();

    // Ingestion uses its own per-minute limiter instead of the global dashboard limiter.
    const ingestRes = await request(app).post("/api/v1/ingest").send({ events: [] });
    expect(ingestRes.headers["ratelimit-limit"]).not.toBe(globalLimit);
  });

  it("deletes the project document before clearing child collections (BUG-010)", async () => {
    const { token, project } = await setupUserAndProject(app);
    const deleteManySpy = vi
      .spyOn(RequestEvent, "deleteMany")
      .mockRejectedValueOnce(new Error("simulated child delete failure"));

    const res = await request(app)
      .delete(`/api/v1/projects/${project.id}`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(500);
    deleteManySpy.mockRestore();

    // Project must already be gone so its API key stops authenticating immediately.
    await request(app)
      .delete(`/api/v1/projects/${project.id}`)
      .set("Authorization", `Bearer ${token}`)
      .expect(404);
  });
});
