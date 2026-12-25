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
  JWT_EXPIRES_IN: z.string().min(1).default("24h"),
  RATE_LIMIT_WINDOW_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(15 * 60 * 1000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  EVENT_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(7),
  INGEST_MAX_BATCH_SIZE: z.coerce.number().int().min(1).max(500).default(100),
  INGEST_BODY_LIMIT: z.string().min(1).default("256kb")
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
    EVENT_RETENTION_DAYS: process.env.EVENT_RETENTION_DAYS,
    INGEST_MAX_BATCH_SIZE: process.env.INGEST_MAX_BATCH_SIZE,
    INGEST_BODY_LIMIT: process.env.INGEST_BODY_LIMIT,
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
