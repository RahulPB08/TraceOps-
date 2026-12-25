import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { RequestEvent } from "../../src/models/RequestEvent.js";
import { connectTestDb, clearTestDb, disconnectTestDb } from "../helpers/testDb.js";

async function createUserAndProject(app, email = "owner@example.com", name = "Orders API") {
  const regRes = await request(app).post("/api/v1/auth/register").send({
    name: "Owner",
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

function makeSampleEvent(overrides = {}) {
  const now = new Date().toISOString();
  return {
    eventId: `evt-${Math.random().toString(36).slice(2)}`,
    requestId: "req-1",
    traceId: "a".repeat(32),
    spanId: "b".repeat(16),
    parentSpanId: null,
    serviceName: "order-service",
    method: "GET",
    route: "/api/orders/:id",
    statusCode: 200,
    durationMs: 42.5,
    outcome: "completed",
    startedAt: now,
    completedAt: now,
    ...overrides
  };
}

describe("POST /api/v1/ingest integration", () => {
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

  it("ingests valid events, computes isError from statusCode, and strips unknown sensitive fields", async () => {
    const { project, apiKey } = await createUserAndProject(app);

    const res = await request(app)
      .post("/api/v1/ingest")
      .set("x-api-key", apiKey)
      .send({
        events: [
          makeSampleEvent({
            eventId: "evt-ok",
            statusCode: 200,
            isError: true, // Server derives isError from statusCode (>= 500)
            body: { password: "secret" },
            projectId: "507f1f77bcf86cd799439011"
          }),
          makeSampleEvent({
            eventId: "evt-500",
            statusCode: 500
          })
        ]
      });

    expect(res.status).toBe(202);
    expect(res.body.data).toEqual({ accepted: 2, duplicates: 0, total: 2 });

    const stored = await RequestEvent.find({}).sort({ statusCode: 1 }).lean();
    expect(stored).toHaveLength(2);
    expect(stored[0].projectId.toString()).toBe(project.id);
    expect(stored[0].isError).toBe(false);
    expect(stored[0].body).toBeUndefined();
    expect(stored[1].isError).toBe(true);
  });

  it("rejects missing, invalid, and rotated API keys with 401", async () => {
    const { token, project, apiKey } = await createUserAndProject(app);

    const missing = await request(app)
      .post("/api/v1/ingest")
      .send({ events: [makeSampleEvent()] });
    expect(missing.status).toBe(401);

    const invalid = await request(app)
      .post("/api/v1/ingest")
      .set("x-api-key", "to_live_not_real")
      .send({ events: [makeSampleEvent()] });
    expect(invalid.status).toBe(401);

    // Rotate key and verify old key is rejected immediately.
    await request(app)
      .post(`/api/v1/projects/${project.id}/rotate-key`)
      .set("Authorization", `Bearer ${token}`);

    const rotatedOut = await request(app)
      .post("/api/v1/ingest")
      .set("x-api-key", apiKey)
      .send({ events: [makeSampleEvent()] });
    expect(rotatedOut.status).toBe(401);
  });

  it("deduplicates repeated events idempotently within a project", async () => {
    const { apiKey } = await createUserAndProject(app);
    const shared = makeSampleEvent({ eventId: "evt-dup-1" });
    const fresh = makeSampleEvent({ eventId: "evt-fresh-2" });

    const first = await request(app)
      .post("/api/v1/ingest")
      .set("x-api-key", apiKey)
      .send({ events: [shared] });
    expect(first.body.data).toEqual({ accepted: 1, duplicates: 0, total: 1 });

    const second = await request(app)
      .post("/api/v1/ingest")
      .set("x-api-key", apiKey)
      .send({ events: [shared, fresh] });
    expect(second.status).toBe(202);
    expect(second.body.data).toEqual({ accepted: 1, duplicates: 1, total: 2 });

    expect(await RequestEvent.countDocuments()).toBe(2);
  });

  it("scopes eventId uniqueness per project to preserve isolation", async () => {
    const p1 = await createUserAndProject(app, "a@example.com", "Project A");
    const p2 = await createUserAndProject(app, "b@example.com", "Project B");

    const event = makeSampleEvent({ eventId: "same-event-id" });

    await request(app)
      .post("/api/v1/ingest")
      .set("x-api-key", p1.apiKey)
      .send({ events: [event] })
      .expect(202);

    await request(app)
      .post("/api/v1/ingest")
      .set("x-api-key", p2.apiKey)
      .send({ events: [event] })
      .expect(202);

    expect(await RequestEvent.countDocuments()).toBe(2);
  });

  it("rejects empty or invalid event batches with 400", async () => {
    const { apiKey } = await createUserAndProject(app);

    const empty = await request(app)
      .post("/api/v1/ingest")
      .set("x-api-key", apiKey)
      .send({ events: [] });
    expect(empty.status).toBe(400);

    const badEvent = await request(app)
      .post("/api/v1/ingest")
      .set("x-api-key", apiKey)
      .send({ events: [makeSampleEvent({ durationMs: -5, statusCode: 999 })] });
    expect(badEvent.status).toBe(400);
    expect(badEvent.body.error.code).toBe("VALIDATION_ERROR");
  });
});
