import { describe, it, expect } from "vitest";
import { loadEnv } from "../../src/config/env.js";

const VALID_TEST_SECRET = "a-valid-test-jwt-secret-with-more-than-32-chars";

describe("loadEnv", () => {
  it("loads valid defaults in test environment", () => {
    const config = loadEnv({
      NODE_ENV: "test",
      MONGODB_URI: "mongodb+srv://example.mongodb.net/traceops_test",
      JWT_SECRET: VALID_TEST_SECRET,
      RATE_LIMIT_MAX: undefined,
      INGEST_RATE_LIMIT_MAX: undefined
    });

    expect(config.PORT).toBe(4000);
    expect(config.CORS_ORIGIN).toBe("http://localhost:5173");
    expect(config.RATE_LIMIT_MAX).toBe(1000);
    expect(config.INGEST_RATE_LIMIT_MAX).toBe(600);
    expect(config.JWT_EXPIRES_IN).toBe("24h");
  });

  it("throws a descriptive error when MONGODB_URI is missing outside test mode", () => {
    expect(() =>
      loadEnv({
        NODE_ENV: "production",
        MONGODB_URI: undefined,
        JWT_SECRET: VALID_TEST_SECRET
      })
    ).toThrow(/Invalid environment configuration/);
  });

  it("rejects short JWT_SECRET values", () => {
    expect(() =>
      loadEnv({
        NODE_ENV: "production",
        MONGODB_URI: "mongodb+srv://example.mongodb.net/traceops",
        JWT_SECRET: "too-short"
      })
    ).toThrow(/JWT_SECRET/);
  });

  it("coerces numeric PORT strings and rejects invalid ports", () => {
    const config = loadEnv({
      NODE_ENV: "test",
      PORT: "5050",
      MONGODB_URI: "mongodb://127.0.0.1:27017/traceops_test",
      JWT_SECRET: VALID_TEST_SECRET
    });
    expect(config.PORT).toBe(5050);

    expect(() =>
      loadEnv({
        NODE_ENV: "test",
        PORT: "99999",
        MONGODB_URI: "mongodb://127.0.0.1:27017/traceops_test",
        JWT_SECRET: VALID_TEST_SECRET
      })
    ).toThrow(/PORT/);
  });
});
