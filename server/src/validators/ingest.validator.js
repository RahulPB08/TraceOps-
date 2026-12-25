import { z } from "zod";
import { env } from "../config/env.js";

const VALID_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
const VALID_OUTCOMES = ["completed", "aborted"];
const MAX_DURATION_MS = 24 * 60 * 60 * 1000;
const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;
const RETENTION_MS = env.EVENT_RETENTION_DAYS * 24 * 60 * 60 * 1000;

const isoDateString = z
  .string()
  .datetime({ offset: true })
  .transform((value) => new Date(value));

export const requestEventSchema = z
  .object({
    eventId: z.string().trim().min(1).max(128),
    requestId: z.string().trim().min(1).max(128),
    traceId: z.string().trim().min(1).max(64),
    spanId: z.string().trim().min(1).max(64),
    parentSpanId: z.string().trim().min(1).max(64).nullable().optional().default(null),
    traceFlags: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-f0-9]{2}$/, "traceFlags must be 2 hex characters")
      .optional()
      .default("01"),
    serviceName: z.string().trim().min(1).max(100),
    method: z
      .string()
      .trim()
      .transform((val) => val.toUpperCase())
      .pipe(z.enum(VALID_METHODS)),
    route: z.string().trim().min(1).max(256),
    statusCode: z.number().int().min(0).max(599),
    durationMs: z.number().finite().min(0).max(MAX_DURATION_MS),
    isError: z.boolean().optional(),
    outcome: z.enum(VALID_OUTCOMES).default("completed"),
    startedAt: isoDateString,
    completedAt: isoDateString
  })
  // Strip any unexpected keys (including projectId, bodies, headers, or cookies).
  .strip()
  .superRefine((event, ctx) => {
    const startedMs = event.startedAt.getTime();
    const completedMs = event.completedAt.getTime();
    const nowMs = Date.now();

    if (completedMs < startedMs) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["completedAt"],
        message: "completedAt must not be earlier than startedAt"
      });
    }
    if (startedMs > nowMs + MAX_FUTURE_SKEW_MS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["startedAt"],
        message: "startedAt is too far in the future"
      });
    }
    if (startedMs < nowMs - RETENTION_MS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["startedAt"],
        message: "startedAt is older than the retention window"
      });
    }
  });

export const ingestBatchSchema = z
  .object({
    events: z
      .array(requestEventSchema)
      .min(1, "At least one event is required")
      .max(env.INGEST_MAX_BATCH_SIZE, `Batch cannot exceed ${env.INGEST_MAX_BATCH_SIZE} events`)
  })
  .strip();
