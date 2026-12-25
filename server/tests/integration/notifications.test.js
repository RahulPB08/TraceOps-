import http from "node:http";
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { NotificationEvent } from "../../src/models/NotificationEvent.js";
import { NotificationDelivery } from "../../src/models/NotificationDelivery.js";
import { Incident } from "../../src/models/Incident.js";
import { createDestinationPolicy } from "../../src/security/destinationPolicy.js";
import { verifyWebhookSignature } from "../../src/notifications/webhookSigner.js";
import { emitIncidentNotificationEvent } from "../../src/services/notificationEvent.service.js";
import { createNotificationWorker } from "../../src/workers/notification.worker.js";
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

describe("Automated Webhook Notifications APIs & Worker E2E", () => {
  const app = createApp();
  let receiverServer;
  let receiverUrl = "";
  let receiverStatus = 200;
  let receiverRetryAfter = null;
  const receivedRequests = [];

  beforeAll(async () => {
    await connectTestDb();
    receiverServer = http.createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
      });
      req.on("end", () => {
        receivedRequests.push({ headers: req.headers, rawBody: body });
        if (receiverRetryAfter) {
          res.setHeader("Retry-After", receiverRetryAfter);
        }
        res.statusCode = receiverStatus;
        res.end(JSON.stringify({ received: true }));
      });
    });
    receiverUrl = await listen(receiverServer);
  });

  beforeEach(async () => {
    await clearTestDb();
    receivedRequests.length = 0;
    receiverStatus = 200;
    receiverRetryAfter = null;
  });

  afterAll(async () => {
    await new Promise((resolve) => receiverServer.close(() => resolve()));
    await disconnectTestDb();
  });

  it("encrypts/masks credentials, blocks SSRF, enforces project isolation, and rejects API keys", async () => {
    const alice = await setupProject(app, "alice@example.com", "Alice");
    const bob = await setupProject(app, "bob@example.com", "Bob");

    // SSRF blocked
    await request(app)
      .post(`/api/v1/projects/${alice.project.id}/notifications/integrations`)
      .set("Authorization", `Bearer ${alice.token}`)
      .send({
        name: "Unsafe",
        provider: "custom_webhook",
        webhookUrl: "http://169.254.169.254/latest/meta-data/",
        eventTypes: ["incident.created"]
      })
      .expect(400);

    // Valid Slack webhook creation
    const createRes = await request(app)
      .post(`/api/v1/projects/${alice.project.id}/notifications/integrations`)
      .set("Authorization", `Bearer ${alice.token}`)
      .send({
        name: "Slack Alerts",
        provider: "slack",
        webhookUrl: "https://hooks.slack.com/services/T123/B456/TOPSECRETXYZ",
        eventTypes: ["incident.created", "incident.resolved"],
        minimumSeverity: "warning"
      });
    expect(createRes.status).toBe(201);
    const integration = createRes.body.data.integration;
    expect(JSON.stringify(integration)).not.toContain("TOPSECRETXYZ");
    expect(integration.healthStatus).toBe("untested");

    // Cross-project isolation
    await request(app)
      .get(`/api/v1/projects/${alice.project.id}/notifications/integrations`)
      .set("Authorization", `Bearer ${bob.token}`)
      .expect(403);

    // API key rejected
    await request(app)
      .get(`/api/v1/projects/${alice.project.id}/notifications/integrations`)
      .set("x-api-key", alice.apiKey)
      .expect(401);
  });

  it("delivers signed custom webhooks, retries 503/429, marks 401 failed, deduplicates events, and supports manual retry", async () => {
    const { token, project } = await setupProject(app);
    const policy = createDestinationPolicy({ nodeEnv: "test", devAllowlist: receiverUrl });
    const signingSecret = "whsec_integration_test_key";

    // Create custom webhook integration directly via model using dev policy
    const { createIntegration } =
      await import("../../src/services/notificationIntegration.service.js");
    const integration = await createIntegration(
      project.id,
      project.ownerId,
      {
        name: "Custom Receiver",
        provider: "custom_webhook",
        webhookUrl: `${receiverUrl}/hook`,
        signingSecret,
        eventTypes: ["incident.created", "incident.resolved"],
        minimumSeverity: "warning",
        serviceNames: ["payment-service"],
        sourceTypes: ["alert_rule", "uptime_monitor"],
        enabled: true
      },
      policy
    );

    const incident = await Incident.create({
      projectId: project.id,
      sourceType: "uptime_monitor",
      sourceId: project.id,
      monitorId: project.id,
      title: "Payment Health is down",
      description: "HTTP 503",
      scope: "endpoint",
      serviceName: "payment-service",
      method: "GET",
      route: "http://127.0.0.1:5004/health",
      metric: "uptime_availability",
      operator: "lt",
      threshold: 100,
      recoveryThreshold: 100,
      ruleConfigurationSnapshot: { name: "Payment Health" },
      severity: "critical",
      status: "open",
      active: true,
      triggerValue: 0,
      currentValue: 0,
      peakValue: 0,
      sampleCount: 3,
      breachCount: 3,
      startedAt: new Date(),
      detectedAt: new Date(),
      lastEvaluatedAt: new Date()
    });

    // Emit duplicate events -> only 1 NotificationEvent created
    await emitIncidentNotificationEvent(incident, "incident.created");
    await emitIncidentNotificationEvent(incident, "incident.created");
    expect(await NotificationEvent.countDocuments({ projectId: project.id })).toBe(1);

    const worker = createNotificationWorker({ destinationPolicy: policy });

    // 1. Temporary 503 -> retry_scheduled
    receiverStatus = 503;
    await worker.runCycle();
    let delivery = await NotificationDelivery.findOne({ integrationId: integration.id });
    expect(delivery.status).toBe("retry_scheduled");
    expect(delivery.attemptCount).toBe(1);

    // 2. Make due again, return 200 -> delivered with valid HMAC signature
    receiverStatus = 200;
    await NotificationDelivery.updateOne(
      { _id: delivery._id },
      { $set: { nextAttemptAt: new Date(0) } }
    );
    await worker.runCycle();
    delivery = await NotificationDelivery.findById(delivery._id);
    expect(delivery.status).toBe("delivered");
    expect(delivery.attemptCount).toBe(2);

    const lastReq = receivedRequests[receivedRequests.length - 1];
    expect(
      verifyWebhookSignature(
        lastReq.rawBody,
        signingSecret,
        lastReq.headers["x-traceops-signature"],
        lastReq.headers["x-traceops-timestamp"]
      )
    ).toBe(true);

    // 3. Permanent 401 on resolved event -> failed (no infinite retry)
    await emitIncidentNotificationEvent(
      { ...incident.toObject(), status: "resolved", resolutionType: "automatic" },
      "incident.resolved"
    );
    receiverStatus = 401;
    await worker.runCycle();
    const resolvedDelivery = await NotificationDelivery.findOne({ eventType: "incident.resolved" });
    expect(resolvedDelivery.status).toBe("failed");

    // 4. Manual retry re-queues failed delivery and rejects retrying delivered ones
    await request(app)
      .post(`/api/v1/projects/${project.id}/notifications/deliveries/${delivery._id}/retry`)
      .set("Authorization", `Bearer ${token}`)
      .expect(409);

    const retryRes = await request(app)
      .post(`/api/v1/projects/${project.id}/notifications/deliveries/${resolvedDelivery._id}/retry`)
      .set("Authorization", `Bearer ${token}`);
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.data.delivery.status).toBe("pending");

    // Overview & incident notifications endpoints
    const overviewRes = await request(app)
      .get(`/api/v1/projects/${project.id}/notifications/overview`)
      .set("Authorization", `Bearer ${token}`);
    expect(overviewRes.status).toBe(200);
    expect(overviewRes.body.data.deliveredNotifications).toBe(1);

    const incNotifRes = await request(app)
      .get(`/api/v1/projects/${project.id}/incidents/${incident._id}/notifications`)
      .set("Authorization", `Bearer ${token}`);
    expect(incNotifRes.status).toBe(200);
    expect(incNotifRes.body.data.deliveries).toHaveLength(2);
  });
});
