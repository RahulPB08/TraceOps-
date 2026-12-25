import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const TEST_DEFAULT_MONGODB_URI = "mongodb://127.0.0.1:27017/traceops_test";
const TEST_DEFAULT_JWT_SECRET = "traceops-test-secret-key-do-not-use-in-production";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  MONGODB_URI: z.string().min(1, "MONGODB_URI is required"),
  CORS_ORIGIN: z.string().default("http://localhost:5173"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters long"),
  // A bare number such as "24" is read by jsonwebtoken as milliseconds, so require an explicit unit.
  JWT_EXPIRES_IN: z
    .string()
    .trim()
    .regex(
      /^[1-9]\d*\s?(ms|s|m|h|d|w|y)$/i,
      "JWT_EXPIRES_IN must be a positive duration with a unit, for example 15m, 24h or 7d"
    )
    .default("24h"),
  RATE_LIMIT_WINDOW_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(15 * 60 * 1000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(1000),
  INGEST_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(600),
  EVENT_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(7),
  INGEST_MAX_BATCH_SIZE: z.coerce.number().int().min(1).max(500).default(100),
  INGEST_BODY_LIMIT: z.string().min(1).default("256kb"),
  UPTIME_DEV_ALLOWLIST: z.string().default(""),
  UPTIME_CHECK_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(14),
  UPTIME_SCHEDULER_ENABLED: z.enum(["true", "false"]).optional(),
  TRACEOPS_WEBHOOK_ENCRYPTION_KEY: z.string().default(""),
  WEBHOOK_DEV_ALLOWLIST: z.string().default(""),
  PUBLIC_APP_URL: z.string().default(""),
  NOTIFICATION_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  NOTIFICATION_WORKER_ENABLED: z.enum(["true", "false"]).optional(),
  TRUST_PROXY: z.enum(["true", "false"]).optional()
});

export function loadEnv(overrides = {}) {
  const nodeEnv = overrides.NODE_ENV ?? process.env.NODE_ENV ?? "development";
  const isTest = nodeEnv === "test";

  const candidate = {
    NODE_ENV: nodeEnv,
    PORT: process.env.PORT,
    MONGODB_URI: process.env.MONGODB_URI || (isTest ? TEST_DEFAULT_MONGODB_URI : undefined),
    CORS_ORIGIN: process.env.CORS_ORIGIN,
    LOG_LEVEL: process.env.LOG_LEVEL || (isTest ? "silent" : undefined),
    JWT_SECRET: process.env.JWT_SECRET || (isTest ? TEST_DEFAULT_JWT_SECRET : undefined),
    JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN,
    RATE_LIMIT_WINDOW_MS: process.env.RATE_LIMIT_WINDOW_MS,
    RATE_LIMIT_MAX: process.env.RATE_LIMIT_MAX,
    INGEST_RATE_LIMIT_MAX: process.env.INGEST_RATE_LIMIT_MAX,
    EVENT_RETENTION_DAYS: process.env.EVENT_RETENTION_DAYS,
    INGEST_MAX_BATCH_SIZE: process.env.INGEST_MAX_BATCH_SIZE,
    INGEST_BODY_LIMIT: process.env.INGEST_BODY_LIMIT,
    UPTIME_DEV_ALLOWLIST: process.env.UPTIME_DEV_ALLOWLIST,
    UPTIME_CHECK_RETENTION_DAYS: process.env.UPTIME_CHECK_RETENTION_DAYS,
    UPTIME_SCHEDULER_ENABLED: process.env.UPTIME_SCHEDULER_ENABLED,
    TRACEOPS_WEBHOOK_ENCRYPTION_KEY: process.env.TRACEOPS_WEBHOOK_ENCRYPTION_KEY,
    WEBHOOK_DEV_ALLOWLIST: process.env.WEBHOOK_DEV_ALLOWLIST,
    PUBLIC_APP_URL: process.env.PUBLIC_APP_URL,
    NOTIFICATION_RETENTION_DAYS: process.env.NOTIFICATION_RETENTION_DAYS,
    NOTIFICATION_WORKER_ENABLED: process.env.NOTIFICATION_WORKER_ENABLED,
    TRUST_PROXY: process.env.TRUST_PROXY,
    ...overrides
  };

  const parsed = envSchema.safeParse(candidate);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  return parsed.data;
}

export const env = loadEnv();
