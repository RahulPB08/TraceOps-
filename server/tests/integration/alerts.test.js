import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { AlertRule } from "../../src/models/AlertRule.js";
import { Incident } from "../../src/models/Incident.js";
import { RequestEvent } from "../../src/models/RequestEvent.js";
import { evaluateRule } from "../../src/services/ruleEvaluation.service.js";
import { connectTestDb, clearTestDb, disconnectTestDb } from "../helpers/testDb.js";

async function setupProject(app, email = "owner@example.com", name = "Payments") {
  const regRes = await request(app).post("/api/v1/auth/register").send({
    name: "Owner",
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

async function seedEvents(
  projectId,
  { count, errorCount = 0, serviceName = "payment-service", durationMs = 50, at }
) {
  const docs = [];
  for (let i = 0; i < count; i += 1) {
    const isErr = i < errorCount;
    docs.push({
      eventId: `evt-${at.getTime()}-${i}-${Math.random().toString(36).slice(2)}`,
      projectId,
      serviceName,
      requestId: `req-${at.getTime()}-${i}`,
      traceId: `${(i + 1).toString(16).padStart(32, "a")}`,
      spanId: `${(i + 1).toString(16).padStart(16, "b")}`,
      parentSpanId: null,
      method: "POST",
      route: "/api/payments/charge",
      statusCode: isErr ? 500 : 200,
      durationMs,
      isError: isErr,
      outcome: "completed",
      startedAt: at,
      completedAt: new Date(at.getTime() + durationMs),
      receivedAt: at
    });
  }
  await RequestEvent.insertMany(docs);
}

describe("Alert Rules & Incident Detection APIs", () => {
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

  it("handles full alert rule lifecycle: create, preview, consecutive breaches, dedup, ack, hysteresis recovery, and recurrence", async () => {
    const { token, project } = await setupProject(app);

    // Create rule: >5% 5xx error rate, recover <=3%, 2 consecutive breaches, 2 consecutive recoveries, min 10 samples
    const createRes = await request(app)
      .post(`/api/v1/projects/${project.id}/alert-rules`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        name: "High payment error rate",
        scope: "service",
        serviceName: "payment-service",
        metric: "server_error_rate",
        operator: "gt",
        threshold: 5,
        recoveryThreshold: 3,
        windowSeconds: 60,
        evaluationIntervalSeconds: 30,
        minimumSamples: 10,
        consecutiveBreaches: 2,
        consecutiveRecoveries: 2,
        severity: "critical",
        enabled: true
      });
    expect(createRes.status).toBe(201);
    const ruleId = createRes.body.data.rule.id;

    // Align to an exact minute boundary so +5s always stays inside the same 30s evaluation slot.
    const baseTime = Math.floor((Date.now() - 10 * 60 * 1000) / 60000) * 60000;
    const t0 = new Date(baseTime);

    // Insufficient data (<10 samples) must NOT open an incident even with 100% errors.
    await seedEvents(project.id, { count: 2, errorCount: 2, at: t0 });
    const ruleDoc0 = await AlertRule.findById(ruleId);
    const insufficient = await evaluateRule(ruleDoc0, t0);
    expect(insufficient.status).toBe("insufficient_data");
    expect(await Incident.countDocuments()).toBe(0);

    // Preview does not mutate state or open incidents.
    const previewRes = await request(app)
      .post(`/api/v1/projects/${project.id}/alert-rules/preview`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        scope: "service",
        serviceName: "payment-service",
        metric: "server_error_rate",
        operator: "gt",
        threshold: 5,
        recoveryThreshold: 3,
        windowSeconds: 60,
        minimumSamples: 10
      });
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.data.sufficientData).toBe(false);

    // First breach (20% error rate) -> breachCount = 1, no incident yet.
    const t1 = new Date(baseTime + 2 * 60 * 1000);
    await seedEvents(project.id, { count: 10, errorCount: 2, at: t1 });
    const ruleDoc1 = await AlertRule.findById(ruleId);
    const eval1 = await evaluateRule(ruleDoc1, t1);
    expect(eval1.status).toBe("breached");
    expect(eval1.breachCount).toBe(1);
    expect(await Incident.countDocuments()).toBe(0);

    // Duplicate slot must NOT increment breachCount again.
    const ruleDup = await AlertRule.findById(ruleId);
    const evalDup = await evaluateRule(ruleDup, new Date(t1.getTime() + 5000));
    expect(evalDup.status).toBe("skipped_duplicate_slot");

    // Second consecutive breach -> creates incident!
    const t2 = new Date(baseTime + 2 * 60 * 1000 + 35 * 1000);
    await seedEvents(project.id, { count: 10, errorCount: 4, at: t2 });
    const ruleDoc2 = await AlertRule.findById(ruleId);
    const eval2 = await evaluateRule(ruleDoc2, t2);
    expect(eval2.incidentAction).toBe("created");
    expect(await Incident.countDocuments({ active: true })).toBe(1);

    // Third breach updates peak/current value without creating a duplicate incident.
    const t3 = new Date(baseTime + 2 * 60 * 1000 + 70 * 1000);
    await seedEvents(project.id, { count: 10, errorCount: 8, at: t3 });
    const ruleDoc3 = await AlertRule.findById(ruleId);
    const eval3 = await evaluateRule(ruleDoc3, t3);
    expect(eval3.incidentAction).toBe("updated");
    expect(await Incident.countDocuments({ active: true })).toBe(1);

    const activeInc = await Incident.findOne({ projectId: project.id, active: true });
    expect(activeInc.peakValue).toBeGreaterThanOrEqual(46);

    // Service Map reflects active incident badge on payment-service.
    const graphRes = await request(app)
      .get(`/api/v1/projects/${project.id}/dependencies?range=1h`)
      .set("Authorization", `Bearer ${token}`);
    const payNode = graphRes.body.data.nodes.find((n) => n.id === "payment-service");
    expect(payNode.activeIncidentCount).toBe(1);
    expect(payNode.criticalIncidentCount).toBe(1);

    // Acknowledge incident (idempotent).
    const ack1 = await request(app)
      .post(`/api/v1/projects/${project.id}/incidents/${activeInc._id}/acknowledge`)
      .set("Authorization", `Bearer ${token}`);
    expect(ack1.status).toBe(200);
    expect(ack1.body.data.incident.status).toBe("acknowledged");

    const ack2 = await request(app)
      .post(`/api/v1/projects/${project.id}/incidents/${activeInc._id}/acknowledge`)
      .set("Authorization", `Bearer ${token}`);
    expect(ack2.status).toBe(200);

    // Recovery hysteresis: 1st healthy evaluation -> recovering, NOT resolved yet.
    const t4 = new Date(baseTime + 5 * 60 * 1000);
    await seedEvents(project.id, { count: 20, errorCount: 0, at: t4 });
    const ruleDoc4 = await AlertRule.findById(ruleId);
    const eval4 = await evaluateRule(ruleDoc4, t4);
    expect(eval4.incidentAction).toBe("recovering");
    expect(await Incident.countDocuments({ active: true })).toBe(1);

    // 2nd consecutive healthy evaluation -> automatically resolved!
    const t5 = new Date(baseTime + 5 * 60 * 1000 + 35 * 1000);
    await seedEvents(project.id, { count: 20, errorCount: 0, at: t5 });
    const ruleDoc5 = await AlertRule.findById(ruleId);
    const eval5 = await evaluateRule(ruleDoc5, t5);
    expect(eval5.incidentAction).toBe("resolved");
    expect(await Incident.countDocuments({ active: true })).toBe(0);

    const resolvedInc = await Incident.findById(activeInc._id);
    expect(resolvedInc.resolutionType).toBe("automatic");
    expect(resolvedInc.status).toBe("resolved");
    expect(resolvedInc.timeline.map((e) => e.type)).toEqual([
      "detected",
      "acknowledged",
      "recovery_started",
      "auto_resolved"
    ]);

    // Acknowledging a resolved incident returns 409 INVALID_TRANSITION.
    await request(app)
      .post(`/api/v1/projects/${project.id}/incidents/${activeInc._id}/acknowledge`)
      .set("Authorization", `Bearer ${token}`)
      .expect(409);

    // Overview & details endpoints return accurate metrics and reconstructed history.
    const ov = await request(app)
      .get(`/api/v1/projects/${project.id}/incidents/overview?range=7d`)
      .set("Authorization", `Bearer ${token}`);
    expect(ov.body.data.resolvedIncidents).toBe(1);
    expect(ov.body.data.openIncidents).toBe(0);

    const detail = await request(app)
      .get(`/api/v1/projects/${project.id}/incidents/${activeInc._id}`)
      .set("Authorization", `Bearer ${token}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.metricHistory.length).toBeGreaterThan(0);
  });

  it("closes active incidents as config_change when disabled or deleted and enforces isolation", async () => {
    const alice = await setupProject(app, "alice@example.com", "Alice");
    const bob = await setupProject(app, "bob@example.com", "Bob");

    // Reject invalid recovery threshold direction.
    await request(app)
      .post(`/api/v1/projects/${alice.project.id}/alert-rules`)
      .set("Authorization", `Bearer ${alice.token}`)
      .send({
        name: "Invalid rule",
        scope: "project",
        metric: "server_error_rate",
        operator: "gt",
        threshold: 5,
        recoveryThreshold: 10
      })
      .expect(400);

    const ruleRes = await request(app)
      .post(`/api/v1/projects/${alice.project.id}/alert-rules`)
      .set("Authorization", `Bearer ${alice.token}`)
      .send({
        name: "Endpoint failures",
        scope: "endpoint",
        serviceName: "order-service",
        method: "POST",
        route: "/api/orders",
        metric: "server_error_count",
        operator: "gte",
        threshold: 2,
        recoveryThreshold: 0,
        windowSeconds: 60,
        evaluationIntervalSeconds: 30,
        minimumSamples: 2,
        consecutiveBreaches: 1,
        consecutiveRecoveries: 1,
        severity: "warning"
      })
      .expect(201);
    const ruleId = ruleRes.body.data.rule.id;

    // Cross-project access denied.
    await request(app)
      .get(`/api/v1/projects/${alice.project.id}/alert-rules`)
      .set("Authorization", `Bearer ${bob.token}`)
      .expect(403);
    await request(app)
      .get(`/api/v1/projects/${alice.project.id}/incidents`)
      .set("Authorization", `Bearer ${bob.token}`)
      .expect(403);
    await request(app).get(`/api/v1/projects/${alice.project.id}/alert-rules`).expect(401);

    // Seed failing events and trigger incident.
    const now = new Date();
    await RequestEvent.insertMany([
      {
        eventId: "e1",
        projectId: alice.project.id,
        serviceName: "order-service",
        requestId: "r1",
        traceId: "1".repeat(32),
        spanId: "1".repeat(16),
        method: "POST",
        route: "/api/orders",
        statusCode: 500,
        durationMs: 40,
        isError: true,
        outcome: "completed",
        startedAt: now,
        completedAt: now,
        receivedAt: now
      },
      {
        eventId: "e2",
        projectId: alice.project.id,
        serviceName: "order-service",
        requestId: "r2",
        traceId: "2".repeat(32),
        spanId: "2".repeat(16),
        method: "POST",
        route: "/api/orders",
        statusCode: 500,
        durationMs: 60,
        isError: true,
        outcome: "completed",
        startedAt: now,
        completedAt: now,
        receivedAt: now
      }
    ]);

    const ruleDoc = await AlertRule.findById(ruleId);
    await evaluateRule(ruleDoc, now);
    expect(await Incident.countDocuments({ active: true })).toBe(1);

    // Disabling rule closes active incident with resolutionType: config_change.
    await request(app)
      .patch(`/api/v1/projects/${alice.project.id}/alert-rules/${ruleId}/status`)
      .set("Authorization", `Bearer ${alice.token}`)
      .send({ enabled: false })
      .expect(200);

    const closed = await Incident.findOne({ ruleId });
    expect(closed.status).toBe("resolved");
    expect(closed.resolutionType).toBe("config_change");

    // Deleting rule preserves historical incident.
    await request(app)
      .delete(`/api/v1/projects/${alice.project.id}/alert-rules/${ruleId}`)
      .set("Authorization", `Bearer ${alice.token}`)
      .expect(200);
    expect(await Incident.countDocuments({ ruleId })).toBe(1);
  });

  it("keeps breachCount unchanged and status breached inside the hysteresis band (BUG-006)", async () => {
    const { token, project } = await setupProject(app, "hyst@example.com", "Hysteresis");

    const createRes = await request(app)
      .post(`/api/v1/projects/${project.id}/alert-rules`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        name: "Hysteresis rule",
        scope: "service",
        serviceName: "payment-service",
        metric: "server_error_rate",
        operator: "gt",
        threshold: 5,
        recoveryThreshold: 2,
        windowSeconds: 60,
        evaluationIntervalSeconds: 30,
        minimumSamples: 10,
        consecutiveBreaches: 1,
        consecutiveRecoveries: 2,
        severity: "warning",
        enabled: true
      })
      .expect(201);
    const ruleId = createRes.body.data.rule.id;

    const baseTime = Math.floor((Date.now() - 10 * 60 * 1000) / 60000) * 60000;
    const t0 = new Date(baseTime);

    // 10% error rate breaches gt 5 -> opens incident with breachCount = 1.
    await seedEvents(project.id, { count: 10, errorCount: 1, at: t0 });
    const evalOpen = await evaluateRule(await AlertRule.findById(ruleId), t0);
    expect(evalOpen.incidentAction).toBe("created");
    expect(evalOpen.breachCount).toBe(1);

    // Next window has 3% error rate (between recovery <= 2 and breach > 5).
    const t1 = new Date(baseTime + 2 * 60 * 1000);
    await seedEvents(project.id, { count: 100, errorCount: 3, at: t1 });
    const evalBand1 = await evaluateRule(await AlertRule.findById(ruleId), t1);
    expect(evalBand1.value).toBe(3);
    expect(evalBand1.breachCount).toBe(1);
    expect(evalBand1.status).toBe("breached");

    const t2 = new Date(baseTime + 2 * 60 * 1000 + 35 * 1000);
    await seedEvents(project.id, { count: 100, errorCount: 3, at: t2 });
    const evalBand2 = await evaluateRule(await AlertRule.findById(ruleId), t2);
    expect(evalBand2.breachCount).toBe(1);
    expect(evalBand2.status).toBe("breached");
  });
});
