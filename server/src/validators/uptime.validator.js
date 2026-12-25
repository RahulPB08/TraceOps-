import { z } from "zod";
import {
  UPTIME_METHODS,
  UPTIME_STATUSES,
  UPTIME_OUTCOMES,
  UPTIME_DEFAULTS,
  UPTIME_LIMITS
} from "../config/uptimeDefaults.js";
import { projectIdParamSchema } from "./project.validator.js";

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

export const monitorIdParamSchema = projectIdParamSchema.extend({
  monitorId: z.string().regex(objectIdRegex, "Invalid monitorId")
});

const expectedStatusCodesSchema = z
  .array(z.number().int().min(100).max(599))
  .min(1)
  .max(UPTIME_LIMITS.MAX_EXPECTED_STATUS_CODES)
  .transform((codes) => Array.from(new Set(codes)).sort((a, b) => a - b));

const baseMonitorBody = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(400).optional().default(""),
  url: z.string().trim().min(1).max(UPTIME_LIMITS.MAX_URL_LENGTH),
  method: z.enum(UPTIME_METHODS).optional().default(UPTIME_DEFAULTS.METHOD),
  expectedStatusCodes: expectedStatusCodesSchema
    .optional()
    .default([...UPTIME_DEFAULTS.EXPECTED_STATUS_CODES]),
  intervalSeconds: z
    .number()
    .int()
    .min(UPTIME_LIMITS.MIN_INTERVAL_SECONDS)
    .max(UPTIME_LIMITS.MAX_INTERVAL_SECONDS)
    .optional()
    .default(UPTIME_DEFAULTS.INTERVAL_SECONDS),
  timeoutMs: z
    .number()
    .int()
    .min(UPTIME_LIMITS.MIN_TIMEOUT_MS)
    .max(UPTIME_LIMITS.MAX_TIMEOUT_MS)
    .optional()
    .default(UPTIME_DEFAULTS.TIMEOUT_MS),
  failureThreshold: z
    .number()
    .int()
    .min(UPTIME_LIMITS.MIN_THRESHOLD_COUNT)
    .max(UPTIME_LIMITS.MAX_THRESHOLD_COUNT)
    .optional()
    .default(UPTIME_DEFAULTS.FAILURE_THRESHOLD),
  recoveryThreshold: z
    .number()
    .int()
    .min(UPTIME_LIMITS.MIN_THRESHOLD_COUNT)
    .max(UPTIME_LIMITS.MAX_THRESHOLD_COUNT)
    .optional()
    .default(UPTIME_DEFAULTS.RECOVERY_THRESHOLD),
  responseTimeThresholdMs: z
    .number()
    .int()
    .min(50)
    .max(UPTIME_LIMITS.MAX_RESPONSE_TIME_THRESHOLD_MS)
    .optional()
    .default(UPTIME_DEFAULTS.RESPONSE_TIME_THRESHOLD_MS),
  serviceName: z
    .string()
    .trim()
    .max(100)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null)),
  enabled: z.boolean().optional().default(true)
});

export const createMonitorSchema = baseMonitorBody.refine(
  (data) => data.timeoutMs < data.intervalSeconds * 1000,
  {
    message: "timeoutMs must be smaller than intervalSeconds * 1000",
    path: ["timeoutMs"]
  }
);

export const updateMonitorSchema = baseMonitorBody
  .partial()
  .omit({ enabled: true })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update"
  });

export const monitorStatusSchema = z.object({
  enabled: z.boolean()
});

export const monitorListQuerySchema = z.object({
  status: z.enum(UPTIME_STATUSES).optional(),
  enabled: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === "true")),
  service: z.string().trim().max(100).optional(),
  search: z.string().trim().max(120).optional(),
  sortBy: z
    .enum(["createdAt", "name", "status", "lastCheckAt", "lastResponseTimeMs"])
    .optional()
    .default("createdAt"),
  order: z.enum(["asc", "desc"]).optional().default("desc"),
  page: z.coerce.number().int().min(1).max(1000).optional().default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(UPTIME_LIMITS.MAX_PAGE_LIMIT)
    .optional()
    .default(UPTIME_LIMITS.DEFAULT_PAGE_LIMIT)
});

export const uptimeRangeQuerySchema = z
  .object({
    range: z.enum(["1h", "24h", "7d"]).optional().default("24h"),
    from: z.string().datetime({ offset: true }).optional(),
    to: z.string().datetime({ offset: true }).optional()
  })
  .refine((q) => (q.from && q.to) || (!q.from && !q.to), {
    message: "Both 'from' and 'to' must be provided together"
  })
  .refine(
    (q) => {
      if (!q.from || !q.to) return true;
      const diff = new Date(q.to).getTime() - new Date(q.from).getTime();
      return diff > 0 && diff <= 7 * 24 * 60 * 60 * 1000;
    },
    { message: "Custom range must be positive and at most 7 days" }
  );

export const monitorChecksQuerySchema = z
  .object({
    range: z.enum(["1h", "24h", "7d"]).optional().default("24h"),
    from: z.string().datetime({ offset: true }).optional(),
    to: z.string().datetime({ offset: true }).optional(),
    outcome: z.enum(UPTIME_OUTCOMES).optional(),
    statusCode: z.coerce.number().int().min(100).max(599).optional(),
    includeManual: z
      .enum(["true", "false"])
      .optional()
      .transform((v) => (v === undefined ? true : v === "true")),
    sortBy: z.enum(["startedAt", "responseTimeMs", "statusCode"]).optional().default("startedAt"),
    order: z.enum(["asc", "desc"]).optional().default("desc"),
    page: z.coerce.number().int().min(1).max(1000).optional().default(1),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(UPTIME_LIMITS.MAX_PAGE_LIMIT)
      .optional()
      .default(UPTIME_LIMITS.DEFAULT_PAGE_LIMIT)
  })
  .refine((q) => (q.from && q.to) || (!q.from && !q.to), {
    message: "Both 'from' and 'to' must be provided together"
  });
