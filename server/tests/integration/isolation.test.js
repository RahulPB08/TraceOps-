import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { createApp } from "../../src/app.js";
import { Project } from "../../src/models/Project.js";
import { AlertRule } from "../../src/models/AlertRule.js";
import { Incident } from "../../src/models/Incident.js";
import { UptimeMonitor } from "../../src/models/UptimeMonitor.js";
import { NotificationIntegration } from "../../src/models/NotificationIntegration.js";
import { connectTestDb, clearTestDb, disconnectTestDb } from "../helpers/testDb.js";

async function registerUser(app, email, name) {
  const res = await request(app).post("/api/v1/auth/register").send({
    name,
    email,
    password: "Password123!"
  });
  expect(res.status).toBe(201);
  return { token: res.body.data.token, user: res.body.data.user };
}

describe("Complete cross-user isolation across all 54 project-scoped routes", () => {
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

  it("denies User B access (403) on every project-scoped route belonging to User A and leaves User A data intact", async () => {
    const alice = await registerUser(app, "alice-iso@example.com", "Alice");
    const bob = await registerUser(app, "bob-iso@example.com", "Bob");

    // Alice creates a project
    const projRes = await request(app)
      .post("/api/v1/projects")
      .set("Authorization", `Bearer ${alice.token}`)
      .send({ name: "Alice Private Project", description: "Sensitive telemetry" })
      .expect(201);
    const projectId = projRes.body.data.project.id;
    const apiKey = projRes.body.data.apiKey;

    // Seed real request event belonging to Alice
    const now = new Date().toISOString();
    const traceId = "a".repeat(32);
    const requestId = "iso-req-1";
    await request(app)
      .post("/api/v1/ingest")
      .set("x-api-key", apiKey)
      .send({
        events: [
          {
            eventId: "iso-evt-1",
            requestId,
            traceId,
            spanId: "b".repeat(16),
            serviceName: "payment-service",
            method: "GET",
            route: "/api/charge",
            statusCode: 200,
            durationMs: 42,
            outcome: "completed",
            startedAt: now,
            completedAt: now
          }
        ]
      })
      .expect(202);

    // Seed real AlertRule belonging to Alice
    const ruleRes = await request(app)
      .post(`/api/v1/projects/${projectId}/alert-rules`)
      .set("Authorization", `Bearer ${alice.token}`)
      .send({
        name: "High error rate",
        scope: "project",
        metric: "server_error_rate",
        operator: "gt",
        threshold: 5,
        recoveryThreshold: 2,
        windowSeconds: 300,
        evaluationIntervalSeconds: 30,
        minimumSamples: 10,
        consecutiveBreaches: 2,
        consecutiveRecoveries: 2,
        severity: "critical",
        enabled: true
      })
      .expect(201);
    const ruleId = ruleRes.body.data.rule.id;

    // Seed real Incident belonging to Alice
    const incident = await Incident.create({
      projectId,
      ruleId,
      title: "High error rate detected",
      scope: "project",
      sourceType: "alert_rule",
      metric: "server_error_rate",
      operator: "gt",
      threshold: 5,
      recoveryThreshold: 2,
      ruleConfigurationSnapshot: { name: "High error rate", metric: "server_error_rate" },
      severity: "critical",
      status: "open",
      active: true,
      triggerValue: 12,
      currentValue: 12,
      peakValue: 12,
      sampleCount: 20,
      startedAt: new Date(),
      detectedAt: new Date(),
      lastEvaluatedAt: new Date()
    });
    const incidentId = incident._id.toString();

    // Seed real UptimeMonitor belonging to Alice
    const monitor = await UptimeMonitor.create({
      projectId,
      name: "Alice Health",
      url: "https://example.com/health",
      method: "GET",
      expectedStatusCodes: [200],
      intervalSeconds: 60,
      timeoutMs: 5000,
      failureThreshold: 3,
      recoveryThreshold: 2,
      responseTimeThresholdMs: 1000,
      enabled: true,
      status: "pending",
      createdBy: alice.user.id
    });
    const monitorId = monitor._id.toString();

    // Seed real NotificationIntegration belonging to Alice
    const integration = await NotificationIntegration.create({
      projectId,
      name: "Alice Webhook",
      provider: "custom_webhook",
      encryptedWebhookUrl: "enc-dummy-value",
      destinationPreview: "https://example.com/...",
      eventTypes: ["incident.created"],
      minimumSeverity: "warning",
      serviceNames: [],
      sourceTypes: ["alert_rule"],
      enabled: true,
      createdBy: alice.user.id
    });
    const integrationId = integration._id.toString();
    const deliveryId = new mongoose.Types.ObjectId().toString();
    const instanceId = "550e8400-e29b-41d4-a716-446655440000";

    const validRuleBody = {
      name: "Bob Inject Rule",
      scope: "project",
      metric: "server_error_rate",
      operator: "gt",
      threshold: 10,
      recoveryThreshold: 5,
      windowSeconds: 300,
      evaluationIntervalSeconds: 30,
      minimumSamples: 5,
      consecutiveBreaches: 2,
      consecutiveRecoveries: 2,
      severity: "warning",
      enabled: true
    };

    const validMonitorBody = {
      name: "Bob Monitor",
      url: "https://example.com/health",
      method: "GET",
      expectedStatusCodes: [200],
      intervalSeconds: 60,
      timeoutMs: 5000,
      failureThreshold: 3,
      recoveryThreshold: 2,
      responseTimeThresholdMs: 1000
    };

    const validIntegrationBody = {
      name: "Bob Webhook",
      provider: "custom_webhook",
      webhookUrl: "https://example.com/hook",
      eventTypes: ["incident.created"],
      minimumSeverity: "warning"
    };

    const routes = [
      // project.routes.js (4)
      { method: "get", path: `/api/v1/projects/${projectId}` },
      { method: "patch", path: `/api/v1/projects/${projectId}`, body: { name: "Hijacked" } },
      { method: "delete", path: `/api/v1/projects/${projectId}` },
      { method: "post", path: `/api/v1/projects/${projectId}/rotate-key` },

      // analytics.routes.js (8)
      { method: "get", path: `/api/v1/projects/${projectId}/overview` },
      { method: "get", path: `/api/v1/projects/${projectId}/timeseries` },
      { method: "get", path: `/api/v1/projects/${projectId}/endpoints` },
      { method: "get", path: `/api/v1/projects/${projectId}/errors` },
      { method: "get", path: `/api/v1/projects/${projectId}/requests` },
      { method: "get", path: `/api/v1/projects/${projectId}/requests/${requestId}` },
      { method: "get", path: `/api/v1/projects/${projectId}/traces` },
      { method: "get", path: `/api/v1/projects/${projectId}/traces/${traceId}` },

      // dependency.routes.js (3)
      { method: "get", path: `/api/v1/projects/${projectId}/dependencies` },
      {
        method: "get",
        path: `/api/v1/projects/${projectId}/dependencies/details?source=api-gateway&target=payment-service`
      },
      { method: "get", path: `/api/v1/projects/${projectId}/services/payment-service` },

      // alertRule.routes.js (7)
      {
        method: "post",
        path: `/api/v1/projects/${projectId}/alert-rules/preview`,
        body: validRuleBody
      },
      { method: "get", path: `/api/v1/projects/${projectId}/alert-rules` },
      { method: "post", path: `/api/v1/projects/${projectId}/alert-rules`, body: validRuleBody },
      { method: "get", path: `/api/v1/projects/${projectId}/alert-rules/${ruleId}` },
      {
        method: "patch",
        path: `/api/v1/projects/${projectId}/alert-rules/${ruleId}`,
        body: { name: "Hijacked Rule" }
      },
      {
        method: "patch",
        path: `/api/v1/projects/${projectId}/alert-rules/${ruleId}/status`,
        body: { enabled: false }
      },
      { method: "delete", path: `/api/v1/projects/${projectId}/alert-rules/${ruleId}` },

      // incident.routes.js (5)
      { method: "get", path: `/api/v1/projects/${projectId}/incidents/overview` },
      { method: "get", path: `/api/v1/projects/${projectId}/incidents` },
      { method: "get", path: `/api/v1/projects/${projectId}/incidents/${incidentId}` },
      {
        method: "post",
        path: `/api/v1/projects/${projectId}/incidents/${incidentId}/acknowledge`
      },
      {
        method: "post",
        path: `/api/v1/projects/${projectId}/incidents/${incidentId}/resolve`,
        body: { reason: "hijack" }
      },

      // sdkHealth.routes.js (3)
      { method: "get", path: `/api/v1/projects/${projectId}/sdk-health/overview` },
      { method: "get", path: `/api/v1/projects/${projectId}/sdk-health/instances` },
      {
        method: "get",
        path: `/api/v1/projects/${projectId}/sdk-health/instances/${instanceId}`
      },

      // uptime.routes.js (11)
      { method: "get", path: `/api/v1/projects/${projectId}/uptime/overview` },
      { method: "get", path: `/api/v1/projects/${projectId}/uptime/monitors` },
      {
        method: "post",
        path: `/api/v1/projects/${projectId}/uptime/monitors`,
        body: validMonitorBody
      },
      { method: "get", path: `/api/v1/projects/${projectId}/uptime/monitors/${monitorId}` },
      {
        method: "patch",
        path: `/api/v1/projects/${projectId}/uptime/monitors/${monitorId}`,
        body: { name: "Hijacked Monitor" }
      },
      {
        method: "patch",
        path: `/api/v1/projects/${projectId}/uptime/monitors/${monitorId}/status`,
        body: { enabled: false }
      },
      { method: "delete", path: `/api/v1/projects/${projectId}/uptime/monitors/${monitorId}` },
      { method: "post", path: `/api/v1/projects/${projectId}/uptime/monitors/${monitorId}/check` },
      {
        method: "get",
        path: `/api/v1/projects/${projectId}/uptime/monitors/${monitorId}/checks`
      },
      {
        method: "get",
        path: `/api/v1/projects/${projectId}/uptime/monitors/${monitorId}/timeseries`
      },
      {
        method: "get",
        path: `/api/v1/projects/${projectId}/uptime/monitors/${monitorId}/outages`
      },

      // notification.routes.js (12)
      { method: "get", path: `/api/v1/projects/${projectId}/notifications/integrations` },
      {
        method: "post",
        path: `/api/v1/projects/${projectId}/notifications/integrations`,
        body: validIntegrationBody
      },
      {
        method: "get",
        path: `/api/v1/projects/${projectId}/notifications/integrations/${integrationId}`
      },
      {
        method: "patch",
        path: `/api/v1/projects/${projectId}/notifications/integrations/${integrationId}`,
        body: { name: "Hijacked Webhook" }
      },
      {
        method: "patch",
        path: `/api/v1/projects/${projectId}/notifications/integrations/${integrationId}/status`,
        body: { enabled: false }
      },
      {
        method: "delete",
        path: `/api/v1/projects/${projectId}/notifications/integrations/${integrationId}`
      },
      {
        method: "post",
        path: `/api/v1/projects/${projectId}/notifications/integrations/${integrationId}/test`
      },
      { method: "get", path: `/api/v1/projects/${projectId}/notifications/overview` },
      { method: "get", path: `/api/v1/projects/${projectId}/notifications/deliveries` },
      {
        method: "get",
        path: `/api/v1/projects/${projectId}/notifications/deliveries/${deliveryId}`
      },
      {
        method: "post",
        path: `/api/v1/projects/${projectId}/notifications/deliveries/${deliveryId}/retry`
      },
      {
        method: "get",
        path: `/api/v1/projects/${projectId}/incidents/${incidentId}/notifications`
      },

      // realtime.routes.js (1)
      { method: "get", path: `/api/v1/projects/${projectId}/events/stream` }
    ];

    expect(routes).toHaveLength(54);

    for (const route of routes) {
      let req = request(app)[route.method](route.path).set("Authorization", `Bearer ${bob.token}`);
      if (route.body) {
        req = req.send(route.body);
      }
      const res = await req;
      expect(res.status, `${route.method.toUpperCase()} ${route.path} returned ${res.status}`).toBe(
        403
      );
      expect(res.body?.error?.code).toBe("FORBIDDEN");
    }

    // Verify Alice's records are completely intact after all 54 blocked attempts
    const projectAfter = await Project.findById(projectId).lean();
    expect(projectAfter.name).toBe("Alice Private Project");
    expect((await AlertRule.findById(ruleId).lean()).enabled).toBe(true);
    expect((await Incident.findById(incidentId).lean()).status).toBe("open");
    expect((await UptimeMonitor.findById(monitorId).lean()).name).toBe("Alice Health");
    expect((await NotificationIntegration.findById(integrationId).lean()).name).toBe(
      "Alice Webhook"
    );

    // M-09: Bob also cannot read/modify Alice's resource IDs through Bob's OWN project ID.
    const bobProjRes = await request(app)
      .post("/api/v1/projects")
      .set("Authorization", `Bearer ${bob.token}`)
      .send({ name: "Bob Own Project" })
      .expect(201);
    const bobProjectId = bobProjRes.body.data.project.id;

    const crossResourceChecks = [
      { method: "get", path: `/api/v1/projects/${bobProjectId}/alert-rules/${ruleId}` },
      {
        method: "patch",
        path: `/api/v1/projects/${bobProjectId}/alert-rules/${ruleId}`,
        body: { name: "Sneaky" }
      },
      { method: "delete", path: `/api/v1/projects/${bobProjectId}/alert-rules/${ruleId}` },
      { method: "get", path: `/api/v1/projects/${bobProjectId}/incidents/${incidentId}` },
      {
        method: "post",
        path: `/api/v1/projects/${bobProjectId}/incidents/${incidentId}/acknowledge`
      },
      { method: "get", path: `/api/v1/projects/${bobProjectId}/uptime/monitors/${monitorId}` },
      { method: "delete", path: `/api/v1/projects/${bobProjectId}/uptime/monitors/${monitorId}` },
      {
        method: "get",
        path: `/api/v1/projects/${bobProjectId}/notifications/integrations/${integrationId}`
      },
      {
        method: "delete",
        path: `/api/v1/projects/${bobProjectId}/notifications/integrations/${integrationId}`
      },
      { method: "get", path: `/api/v1/projects/${bobProjectId}/requests/${requestId}` },
      { method: "get", path: `/api/v1/projects/${bobProjectId}/traces/${traceId}` }
    ];

    for (const check of crossResourceChecks) {
      let req = request(app)[check.method](check.path).set("Authorization", `Bearer ${bob.token}`);
      if (check.body) req = req.send(check.body);
      const res = await req;
      expect(
        res.status,
        `cross-resource ${check.method.toUpperCase()} ${check.path} returned ${res.status}`
      ).toBe(404);
    }

    expect((await AlertRule.findById(ruleId).lean()).name).toBe("High error rate");
    expect((await Incident.findById(incidentId).lean()).status).toBe("open");
    expect((await UptimeMonitor.findById(monitorId).lean()).name).toBe("Alice Health");
    expect((await NotificationIntegration.findById(integrationId).lean()).name).toBe(
      "Alice Webhook"
    );
  });
});
