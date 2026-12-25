import http from "node:http";
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { UptimeMonitor } from "../../src/models/UptimeMonitor.js";
import { Incident } from "../../src/models/Incident.js";
import { createDestinationPolicy } from "../../src/security/destinationPolicy.js";
import { executeProbe } from "../../src/services/uptimeProbe.service.js";
import { processScheduledProbeResult } from "../../src/services/uptimeState.service.js";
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

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve(`http://127.0.0.1:${addr.port}`);
    });
  });
}

describe("Active API Uptime Monitoring APIs & Incident Integration", () => {
  const app = createApp();
  let targetServer;
  let targetUrl = "";
  let targetStatus = 200;

  beforeAll(async () => {
    await connectTestDb();
    targetServer = http.createServer((_req, res) => {
      res.statusCode = targetStatus;
      res.end(targetStatus === 200 ? "ok" : "error");
    });
    targetUrl = await listen(targetServer);
  });

  beforeEach(async () => {
    await clearTestDb();
    targetStatus = 200;
  });

  afterAll(async () => {
    await new Promise((resolve) => targetServer.close(() => resolve()));
    await disconnectTestDb();
  });

  it("blocks unsafe URLs, enforces auth and cross-project isolation, and rejects API keys", async () => {
    const alice = await setupProject(app, "alice@example.com", "Alice");
    const bob = await setupProject(app, "bob@example.com", "Bob");

    // SSRF blocked on create
    await request(app)
      .post(`/api/v1/projects/${alice.project.id}/uptime/monitors`)
      .set("Authorization", `Bearer ${alice.token}`)
      .send({ name: "Metadata", url: "http://169.254.169.254/latest/meta-data/" })
      .expect(400);

    // Non-GET/HEAD method rejected
    await request(app)
      .post(`/api/v1/projects/${alice.project.id}/uptime/monitors`)
      .set("Authorization", `Bearer ${alice.token}`)
      .send({ name: "Unsafe Method", url: "https://example.com/health", method: "DELETE" })
      .expect(400);

    // Valid public HTTPS monitor created
    const createRes = await request(app)
      .post(`/api/v1/projects/${alice.project.id}/uptime/monitors`)
      .set("Authorization", `Bearer ${alice.token}`)
      .send({
        name: "Public API",
        url: "https://example.com/health",
        method: "GET",
        expectedStatusCodes: [200],
        intervalSeconds: 60,
        timeoutMs: 5000,
        serviceName: "public-api"
      });
    expect(createRes.status).toBe(201);
    const monitorId = createRes.body.data.monitor.id;

    // Cross-project isolation
    await request(app)
      .get(`/api/v1/projects/${alice.project.id}/uptime/monitors/${monitorId}`)
      .set("Authorization", `Bearer ${bob.token}`)
      .expect(403);

    // API key cannot manage monitors
    await request(app)
      .get(`/api/v1/projects/${alice.project.id}/uptime/monitors`)
      .set("x-api-key", alice.apiKey)
      .expect(401);

    // Overview returns empty-check metrics cleanly (no fake 100%)
    const overviewRes = await request(app)
      .get(`/api/v1/projects/${alice.project.id}/uptime/overview`)
      .set("Authorization", `Bearer ${alice.token}`);
    expect(overviewRes.status).toBe(200);
    expect(overviewRes.body.data.totalMonitors).toBe(1);
    expect(overviewRes.body.data.observedAvailabilityPercent).toBeNull();
  });

  it("executes real probes through outage -> incident -> recovery -> auto-resolve and pause config close", async () => {
    const { token, project } = await setupProject(app);
    const policy = createDestinationPolicy({ nodeEnv: "test", devAllowlist: targetUrl });

    const monitorDoc = await UptimeMonitor.create({
      projectId: project.id,
      createdBy: project.ownerId,
      name: "Target Service Health",
      url: `${targetUrl}/health`,
      method: "GET",
      expectedStatusCodes: [200],
      intervalSeconds: 60,
      timeoutMs: 2000,
      failureThreshold: 2,
      recoveryThreshold: 2,
      responseTimeThresholdMs: 1000,
      serviceName: "target-service",
      enabled: true,
      status: "pending"
    });

    const baseTime = new Date("2026-12-25T12:00:00Z");

    // 1. Healthy check
    const r0 = await executeProbe(monitorDoc, { destinationPolicy: policy, scheduledAt: baseTime });
    await processScheduledProbeResult(monitorDoc, r0, baseTime);

    // 2. Two consecutive 503 failures -> status down & 1 critical uptime incident created
    targetStatus = 503;
    for (let i = 1; i <= 2; i += 1) {
      const t = new Date(baseTime.getTime() + i * 60000);
      const latest = await UptimeMonitor.findById(monitorDoc._id);
      const res = await executeProbe(latest, { destinationPolicy: policy, scheduledAt: t });
      await processScheduledProbeResult(latest, res, t);
    }

    let fresh = await UptimeMonitor.findById(monitorDoc._id);
    expect(fresh.status).toBe("down");
    const activeIncidents = await Incident.find({ projectId: project.id, active: true });
    expect(activeIncidents).toHaveLength(1);
    expect(activeIncidents[0].sourceType).toBe("uptime_monitor");
    expect(activeIncidents[0].severity).toBe("critical");

    // Duplicate slot check is ignored
    const dupRes = await executeProbe(fresh, {
      destinationPolicy: policy,
      scheduledAt: new Date(baseTime.getTime() + 2 * 60000)
    });
    const dupOutcome = await processScheduledProbeResult(
      fresh,
      dupRes,
      new Date(baseTime.getTime() + 2 * 60000)
    );
    expect(dupOutcome.duplicate).toBe(true);

    // 3. Recovery (2 consecutive 200s) -> monitor up & incident auto-resolved
    targetStatus = 200;
    for (let i = 3; i <= 4; i += 1) {
      const t = new Date(baseTime.getTime() + i * 60000);
      fresh = await UptimeMonitor.findById(monitorDoc._id);
      const res = await executeProbe(fresh, { destinationPolicy: policy, scheduledAt: t });
      await processScheduledProbeResult(fresh, res, t);
    }

    fresh = await UptimeMonitor.findById(monitorDoc._id);
    expect(fresh.status).toBe("up");
    const resolvedInc = await Incident.findById(activeIncidents[0]._id);
    expect(resolvedInc.status).toBe("resolved");
    expect(resolvedInc.resolutionType).toBe("automatic");

    // Verify checks, timeseries, and outages endpoints
    const checksRes = await request(app)
      .get(`/api/v1/projects/${project.id}/uptime/monitors/${monitorDoc._id}/checks?range=7d`)
      .set("Authorization", `Bearer ${token}`);
    expect(checksRes.status).toBe(200);
    expect(checksRes.body.data.items.length).toBe(5);

    const outagesRes = await request(app)
      .get(`/api/v1/projects/${project.id}/uptime/monitors/${monitorDoc._id}/outages?range=7d`)
      .set("Authorization", `Bearer ${token}`);
    expect(outagesRes.status).toBe(200);
    expect(outagesRes.body.data.outages).toHaveLength(1);

    // Pause closes monitor cleanly
    const pauseRes = await request(app)
      .patch(`/api/v1/projects/${project.id}/uptime/monitors/${monitorDoc._id}/status`)
      .set("Authorization", `Bearer ${token}`)
      .send({ enabled: false });
    expect(pauseRes.status).toBe(200);
    expect(pauseRes.body.data.monitor.status).toBe("paused");
  });
});
