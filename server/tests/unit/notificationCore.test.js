import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  resolveEncryptionKey,
  encryptSecret,
  decryptSecret,
  maskWebhookUrl,
  redactWebhookUrl
} from "../../src/security/credentialEncryption.js";
import {
  signWebhookPayload,
  verifyWebhookSignature
} from "../../src/notifications/webhookSigner.js";
import {
  parseRetryAfterMs,
  classifyDeliveryOutcome,
  computeNextRetryDelayMs
} from "../../src/notifications/retryPolicy.js";
import { formatProviderPayload } from "../../src/notifications/providers/index.js";
import { matchesIntegration } from "../../src/services/notificationRouting.service.js";
import { createDestinationPolicy } from "../../src/security/destinationPolicy.js";
import { validateProviderWebhookUrl } from "../../src/notifications/webhookTransport.js";

describe("credentialEncryption", () => {
  it("encrypts with unique nonces, detects tampering, requires key in production, and masks URLs", () => {
    const key = crypto.randomBytes(32);
    const secretUrl = "https://hooks.slack.com/services/T000/B000/SUPERSECRETTOKEN";

    const c1 = encryptSecret(secretUrl, key);
    const c2 = encryptSecret(secretUrl, key);
    expect(c1).not.toBe(c2);
    expect(decryptSecret(c1, key)).toBe(secretUrl);

    // Tamper with ciphertext
    const parts = c1.split(":");
    const tampered = `${parts[0]}:${parts[1]}:${parts[2]}:ff${parts[3].slice(2)}`;
    expect(() => decryptSecret(tampered, key)).toThrow();

    expect(() => resolveEncryptionKey({ rawKey: "", nodeEnv: "production" })).toThrow();

    const masked = maskWebhookUrl(secretUrl);
    expect(masked).not.toContain("SUPERSECRETTOKEN");
    expect(redactWebhookUrl(`failed calling ${secretUrl}`, secretUrl)).not.toContain(
      "SUPERSECRETTOKEN"
    );
  });
});

describe("webhookSigner", () => {
  it("signs exact bytes and rejects tampered payloads, wrong secrets, and expired timestamps", () => {
    const body = JSON.stringify({ eventId: "evt-1", ok: true });
    const secret = "whsec_test_secret_12345";
    const nowUnix = 1798200000;
    const { timestamp, signature } = signWebhookPayload(body, secret, nowUnix);

    expect(
      verifyWebhookSignature(body, secret, signature, timestamp, { nowUnix: nowUnix + 60 })
    ).toBe(true);
    expect(
      verifyWebhookSignature(`${body} `, secret, signature, timestamp, { nowUnix: nowUnix + 60 })
    ).toBe(false);
    expect(
      verifyWebhookSignature(body, "wrong-secret", signature, timestamp, { nowUnix: nowUnix + 60 })
    ).toBe(false);
    expect(
      verifyWebhookSignature(body, secret, signature, timestamp, { nowUnix: nowUnix + 600 })
    ).toBe(false);
  });
});

describe("retryPolicy", () => {
  it("classifies retryable vs permanent failures and parses Retry-After headers", () => {
    expect(classifyDeliveryOutcome({ outcome: "success", httpStatus: 200 })).toEqual({
      status: "delivered",
      retryable: false
    });
    expect(classifyDeliveryOutcome({ outcome: "http_error", httpStatus: 503 }).retryable).toBe(
      true
    );
    expect(classifyDeliveryOutcome({ outcome: "http_error", httpStatus: 429 }).retryable).toBe(
      true
    );
    expect(classifyDeliveryOutcome({ outcome: "timeout", httpStatus: null }).retryable).toBe(true);
    expect(classifyDeliveryOutcome({ outcome: "http_error", httpStatus: 401 }).retryable).toBe(
      false
    );
    expect(
      classifyDeliveryOutcome({ outcome: "blocked_destination", httpStatus: null }).retryable
    ).toBe(false);

    expect(parseRetryAfterMs("120")).toBe(120000);
    const future = new Date(1000000 + 45000).toUTCString();
    expect(parseRetryAfterMs(future, 1000000)).toBe(45000);
    expect(computeNextRetryDelayMs(1, { retryAfterHeader: "10" })).toBe(10000);
    expect(computeNextRetryDelayMs(2, { randomFn: () => 0 })).toBe(120000);
  });
});

describe("provider formatters & mention safety", () => {
  const baseIncident = {
    id: "inc-1",
    title: "High error rate <!channel> @everyone",
    sourceType: "alert_rule",
    sourceId: "rule-1",
    serviceName: "payment-service",
    severity: "critical",
    status: "open",
    metric: "server_error_rate",
    currentValue: 18.5,
    threshold: 5,
    detectedAt: "2026-12-25T10:00:00Z",
    resolvedAt: null
  };

  it("formats Slack, Discord (mentions disabled), and versioned custom payloads", () => {
    const slack = formatProviderPayload("slack", {
      eventType: "incident.created",
      incident: baseIncident,
      projectName: "Shop",
      incidentUrl: "https://app.test/projects/p1/incidents/inc-1"
    });
    expect(slack.text).not.toContain("<!channel>");
    expect(slack.blocks[0].type).toBe("header");

    const discord = formatProviderPayload("discord", {
      eventType: "incident.resolved",
      occurredAt: "2026-12-25T10:10:00Z",
      incident: { ...baseIncident, status: "resolved", resolutionType: "manual" },
      projectName: "Shop",
      incidentUrl: "https://app.test/projects/p1/incidents/inc-1"
    });
    expect(discord.allowed_mentions).toEqual({ parse: [] });
    expect(discord.embeds[0].title).toContain("Manual");

    const custom = formatProviderPayload("custom_webhook", {
      eventId: "evt-1",
      eventType: "incident.created",
      occurredAt: "2026-12-25T10:00:00Z",
      projectId: "p1",
      projectName: "Shop",
      incident: baseIncident,
      incidentUrl: "https://app.test/projects/p1/incidents/inc-1"
    });
    expect(custom.schemaVersion).toBe("1.0");
    expect(custom.eventId).toBe("evt-1");
    expect(custom.incident.serviceName).toBe("payment-service");
  });

  it("validates provider-specific URL hosts strictly in production", () => {
    const prodPolicy = createDestinationPolicy({ nodeEnv: "production" });
    expect(() =>
      validateProviderWebhookUrl(
        "slack",
        "https://hooks.slack.com.evil.com/services/a/b/c",
        prodPolicy,
        { nodeEnv: "production" }
      )
    ).toThrow();
    expect(() =>
      validateProviderWebhookUrl("custom_webhook", "http://example.com/hook", prodPolicy, {
        nodeEnv: "production"
      })
    ).toThrow();
    expect(() =>
      validateProviderWebhookUrl(
        "discord",
        "https://discord.com/api/webhooks/123/abc",
        prodPolicy,
        { nodeEnv: "production" }
      )
    ).not.toThrow();
  });
});

describe("notificationRouting.matchesIntegration", () => {
  const evt = {
    eventType: "incident.created",
    incidentSnapshot: {
      severity: "critical",
      serviceName: "payment-service",
      sourceType: "uptime_monitor"
    }
  };

  it("matches event type, severity rank, service names, source types, and enabled state", () => {
    expect(
      matchesIntegration(
        {
          enabled: true,
          eventTypes: ["incident.created"],
          minimumSeverity: "warning",
          serviceNames: ["payment-service"],
          sourceTypes: ["uptime_monitor"]
        },
        evt
      )
    ).toBe(true);

    expect(
      matchesIntegration(
        {
          enabled: true,
          eventTypes: ["incident.created"],
          minimumSeverity: "critical",
          serviceNames: ["inventory-service"],
          sourceTypes: ["uptime_monitor"]
        },
        evt
      )
    ).toBe(false);

    expect(
      matchesIntegration(
        {
          enabled: false,
          eventTypes: ["incident.created"],
          minimumSeverity: "warning",
          serviceNames: [],
          sourceTypes: []
        },
        evt
      )
    ).toBe(false);
  });
});
