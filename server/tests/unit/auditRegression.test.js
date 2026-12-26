import { describe, it, expect, vi } from "vitest";
import bcrypt from "bcrypt";
import { loadEnv } from "../../src/config/env.js";
import { registerSchema } from "../../src/validators/auth.validator.js";
import { requestEventSchema } from "../../src/validators/ingest.validator.js";
import {
  createAlertRuleSchema,
  previewAlertRuleSchema
} from "../../src/validators/alertRule.validator.js";
import { createDestinationPolicy } from "../../src/security/destinationPolicy.js";
import { User } from "../../src/models/User.js";
import { loginUser } from "../../src/services/auth.service.js";

const BASE_ENV = {
  NODE_ENV: "test",
  MONGODB_URI: "mongodb://127.0.0.1:27017/traceops_test",
  JWT_SECRET: "a-valid-test-jwt-secret-with-more-than-32-chars"
};

describe("BUG-002 JWT_EXPIRES_IN must be a duration with a unit", () => {
  it.each(["24", "abc", "h", "-1h"])("rejects %s at startup", (value) => {
    expect(() => loadEnv({ ...BASE_ENV, JWT_EXPIRES_IN: value })).toThrow(/JWT_EXPIRES_IN/);
  });

  it.each(["24h", "15m", "7d", "3600s"])("accepts %s", (value) => {
    expect(loadEnv({ ...BASE_ENV, JWT_EXPIRES_IN: value }).JWT_EXPIRES_IN).toBe(value);
  });
});

describe("BUG-003 registration password must fit bcrypt's 72-byte input", () => {
  const user = { name: "Audit User", email: "audit@example.test" };

  it("rejects a 73-byte password", () => {
    expect(registerSchema.safeParse({ ...user, password: "A".repeat(73) }).success).toBe(false);
  });

  it("rejects a password under 72 characters that exceeds 72 bytes in UTF-8", () => {
    expect(registerSchema.safeParse({ ...user, password: "é".repeat(40) }).success).toBe(false);
  });

  it("accepts a 72-byte password", () => {
    expect(registerSchema.safeParse({ ...user, password: "A".repeat(72) }).success).toBe(true);
  });
});

describe("BUG-004 ingest timestamps must be ordered and within the retention window", () => {
  const now = Date.now();
  const iso = (offsetMs) => new Date(now + offsetMs).toISOString();
  const base = {
    eventId: "evt-1",
    requestId: "req-1",
    traceId: "a".repeat(32),
    spanId: "b".repeat(16),
    serviceName: "svc",
    method: "GET",
    route: "/x",
    statusCode: 200,
    durationMs: 5,
    outcome: "completed"
  };
  const parse = (startedAt, completedAt) =>
    requestEventSchema.safeParse({ ...base, startedAt, completedAt }).success;

  it("accepts a current event", () => {
    expect(parse(iso(-1000), iso(-995))).toBe(true);
  });

  it("rejects completedAt earlier than startedAt", () => {
    expect(parse(iso(-1000), iso(-6000))).toBe(false);
  });

  it("rejects an event dated far in the future", () => {
    expect(parse(iso(24 * 60 * 60 * 1000), iso(24 * 60 * 60 * 1000 + 5))).toBe(false);
  });

  it("tolerates small clock skew into the future", () => {
    expect(parse(iso(60 * 1000), iso(60 * 1000 + 5))).toBe(true);
  });

  it("rejects an event older than the retention window", () => {
    const old = -400 * 24 * 60 * 60 * 1000;
    expect(parse(iso(old), iso(old + 5))).toBe(false);
  });
});

describe("BUG-005 IPv6 transition addresses must not bypass the destination policy", () => {
  const policy = createDestinationPolicy({ nodeEnv: "production" });

  it.each([
    ["6to4 embedding 127.0.0.1", "http://[2002:7f00:1::]/"],
    ["6to4 embedding 10.0.0.1", "http://[2002:a00:1::]/"],
    ["6to4 embedding 169.254.169.254", "http://[2002:a9fe:a9fe::]/"],
    ["Teredo", "http://[2001:0:4136:e378:8000:63bf:3fff:fdd2]/"]
  ])("blocks %s", async (_label, url) => {
    await expect(policy.resolveAndValidateDestination(url)).rejects.toMatchObject({
      name: "DestinationBlockedError"
    });
  });

  it("still allows an ordinary public IPv6 address", async () => {
    const result = await policy.resolveAndValidateDestination("http://[2606:4700:4700::1111]/");
    expect(result.address).toBe("2606:4700:4700::1111");
  });
});

describe("BUG-012 login timing equalization", () => {
  it("runs bcrypt.compare once even when the email does not exist", async () => {
    const findOneSpy = vi.spyOn(User, "findOne").mockReturnValue({
      select: vi.fn().mockResolvedValue(null)
    });
    const compareSpy = vi.spyOn(bcrypt, "compare");

    await expect(
      loginUser({ email: "nobody@example.test", password: "Password123!" })
    ).rejects.toMatchObject({ statusCode: 401, code: "INVALID_CREDENTIALS" });

    expect(compareSpy).toHaveBeenCalledTimes(1);
    findOneSpy.mockRestore();
    compareSpy.mockRestore();
  });
});

describe("BUG-007 request_count rejects lt/lte operators", () => {
  const baseRule = {
    name: "Traffic drop rule",
    scope: "project",
    metric: "request_count",
    threshold: 10,
    recoveryThreshold: 20,
    windowSeconds: 300,
    evaluationIntervalSeconds: 30,
    minimumSamples: 10,
    consecutiveBreaches: 2,
    consecutiveRecoveries: 2,
    severity: "warning",
    enabled: true
  };

  it.each(["lt", "lte"])("rejects %s on create and preview", (operator) => {
    const createRes = createAlertRuleSchema.safeParse({ ...baseRule, operator });
    expect(createRes.success).toBe(false);
    expect(createRes.error.issues[0].message).toMatch(/Uptime Monitoring/);

    const previewRes = previewAlertRuleSchema.safeParse({
      scope: baseRule.scope,
      metric: baseRule.metric,
      operator,
      threshold: baseRule.threshold,
      recoveryThreshold: baseRule.recoveryThreshold,
      windowSeconds: baseRule.windowSeconds,
      minimumSamples: baseRule.minimumSamples
    });
    expect(previewRes.success).toBe(false);
  });

  it.each(["gt", "gte"])("still accepts %s on request_count", (operator) => {
    const res = createAlertRuleSchema.safeParse({
      ...baseRule,
      operator,
      threshold: 100,
      recoveryThreshold: 50
    });
    expect(res.success).toBe(true);
  });
});
