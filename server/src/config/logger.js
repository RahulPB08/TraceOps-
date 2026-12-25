import pino from "pino";
import { env } from "./env.js";

// Redact sensitive fields so credentials and API keys never leak into structured logs.
export const logger = pino({
  level: env.LOG_LEVEL,
  redact: {
    paths: [
      "req.headers.authorization",
      'req.headers["x-api-key"]',
      "req.headers.cookie",
      "password",
      "passwordHash",
      "apiKey",
      "token"
    ],
    censor: "[REDACTED]"
  },
  base: {
    service: "traceops-server",
    env: env.NODE_ENV
  }
});
