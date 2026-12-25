import http from "node:http";
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { sseConnectionManager } from "../../src/realtime/connectionManager.js";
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

describe("Authenticated SSE streaming endpoint", () => {
  const app = createApp();
  let server;
  let baseUrl = "";

  beforeAll(async () => {
    await connectTestDb();
    sseConnectionManager.reopen();
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  beforeEach(async () => {
    await clearTestDb();
    sseConnectionManager.reopen();
  });

  afterAll(async () => {
    sseConnectionManager.shutdown();
    await new Promise((resolve) => server.close(() => resolve()));
    await disconnectTestDb();
  });

  it("rejects unauthenticated and cross-project SSE requests", async () => {
    const alice = await setupProject(app, "alice@example.com", "Alice");
    const bob = await setupProject(app, "bob@example.com", "Bob");

    await request(app).get(`/api/v1/projects/${alice.project.id}/events/stream`).expect(401);
    await request(app)
      .get(`/api/v1/projects/${alice.project.id}/events/stream`)
      .set("Authorization", `Bearer ${bob.token}`)
      .expect(403);
  });

  it("streams stream.connected and post-persistence telemetry events only to authorized project", async () => {
    const alice = await setupProject(app, "alice@example.com", "Alice");
    const bob = await setupProject(app, "bob@example.com", "Bob");

    const controller = new AbortController();
    const streamRes = await fetch(`${baseUrl}/api/v1/projects/${alice.project.id}/events/stream`, {
      headers: {
        Authorization: `Bearer ${alice.token}`,
        Accept: "text/event-stream"
      },
      signal: controller.signal
    });

    expect(streamRes.status).toBe(200);
    expect(streamRes.headers.get("content-type")).toContain("text/event-stream");
    expect(streamRes.headers.get("cache-control")).toContain("no-cache");

    const reader = streamRes.body.getReader();
    const decoder = new TextDecoder();
    let collected = "";

    const readUntil = async (needle, timeoutMs = 3000) => {
      const deadline = Date.now() + timeoutMs;
      while (!collected.includes(needle) && Date.now() < deadline) {
        const { value, done } = await reader.read();
        if (done) break;
        collected += decoder.decode(value, { stream: true });
      }
    };

    await readUntil("event: stream.connected");
    expect(collected).toContain("stream.connected");

    // Bob's ingestion must NOT leak into Alice's stream.
    await request(app)
      .post("/api/v1/ingest")
      .set("x-api-key", bob.apiKey)
      .send({
        events: [
          {
            eventId: "bob-evt-1",
            requestId: "bob-req-1",
            traceId: "b".repeat(32),
            spanId: "2".repeat(16),
            parentSpanId: null,
            traceFlags: "01",
            serviceName: "bob-secret-service",
            method: "GET",
            route: "/api/secret",
            statusCode: 200,
            durationMs: 12,
            outcome: "completed",
            startedAt: new Date().toISOString(),
            completedAt: new Date().toISOString()
          }
        ]
      })
      .expect(202);

    // Alice's ingestion MUST appear in Alice's stream.
    await request(app)
      .post("/api/v1/ingest")
      .set("x-api-key", alice.apiKey)
      .send({
        events: [
          {
            eventId: "alice-evt-1",
            requestId: "alice-req-1",
            traceId: "a".repeat(32),
            spanId: "1".repeat(16),
            parentSpanId: null,
            traceFlags: "01",
            serviceName: "alice-orders",
            method: "GET",
            route: "/api/orders",
            statusCode: 200,
            durationMs: 25,
            outcome: "completed",
            startedAt: new Date().toISOString(),
            completedAt: new Date().toISOString()
          }
        ]
      })
      .expect(202);

    await readUntil("event: telemetry.batch_ingested");
    expect(collected).toContain("alice-orders");
    expect(collected).not.toContain("bob-secret-service");

    controller.abort();
    await reader.cancel().catch(() => {});
  });
});
