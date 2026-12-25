import { z } from "zod";

const OBJECT_ID_REGEX = /^[a-fA-F0-9]{24}$/;
const VALID_RANGES = ["15m", "1h", "24h", "7d"];
const VALID_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
const VALID_STATUS_FILTERS = /^(?:[1-5]xx|[1-5]\d{2})$/;

const baseFilterFields = {
  range: z.enum(VALID_RANGES).default("24h"),
  service: z.string().trim().min(1).max(100).optional(),
  method: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .pipe(z.enum(VALID_METHODS))
    .optional(),
  status: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      VALID_STATUS_FILTERS,
      "Status must be a status class (e.g. 5xx) or exact code (e.g. 404)"
    )
    .optional()
};

export const analyticsFilterQuerySchema = z.object(baseFilterFields);

export const endpointAnalyticsQuerySchema = z.object({
  ...baseFilterFields,
  sortBy: z
    .enum([
      "totalRequests",
      "avgLatencyMs",
      "p95LatencyMs",
      "serverErrors",
      "serverErrorRate",
      "lastSeenAt"
    ])
    .default("totalRequests"),
  order: z.enum(["asc", "desc"]).default("desc"),
  limit: z.coerce.number().int().min(1).max(100).default(50)
});

export const errorGroupsQuerySchema = z.object({
  range: z.enum(VALID_RANGES).default("24h"),
  service: z.string().trim().min(1).max(100).optional(),
  method: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .pipe(z.enum(VALID_METHODS))
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50)
});

export const requestListQuerySchema = z.object({
  ...baseFilterFields,
  search: z.string().trim().max(120).optional(),
  sortBy: z.enum(["startedAt", "durationMs", "statusCode"]).default("startedAt"),
  order: z.enum(["asc", "desc"]).default("desc"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20)
});

export const requestDetailParamSchema = z.object({
  projectId: z.string().regex(OBJECT_ID_REGEX, "Invalid project ID format"),
  requestId: z.string().trim().min(1).max(128)
});

export const traceDetailParamSchema = z.object({
  projectId: z.string().regex(OBJECT_ID_REGEX, "Invalid project ID format"),
  traceId: z.string().trim().min(1).max(64)
});

export const traceListQuerySchema = z.object({
  range: z.enum(VALID_RANGES).default("24h"),
  service: z.string().trim().min(1).max(100).optional(),
  search: z.string().trim().max(64).optional(),
  failed: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  minDurationMs: z.coerce.number().finite().min(0).optional(),
  sortBy: z.enum(["startedAt", "totalDurationMs"]).default("startedAt"),
  order: z.enum(["asc", "desc"]).default("desc"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20)
});
