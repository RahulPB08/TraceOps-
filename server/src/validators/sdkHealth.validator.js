import { z } from "zod";
import { SDK_HEALTH_LIMITS, SDK_HEALTH_STATUSES } from "../config/sdkHealthDefaults.js";
import { projectIdParamSchema } from "./project.validator.js";

const nonNegSafeInt = z.number().int().min(0).refine(Number.isSafeInteger, {
  message: "Must be a safe non-negative integer"
});

const isoDate = z
  .string()
  .datetime({ offset: true })
  .transform((val) => new Date(val));

const nullableIsoDate = z.union([isoDate, z.null()]).optional().default(null);

export const sdkHealthIngestSchema = z.object({
  instanceId: z.string().trim().min(8).max(128),
  sequence: z.number().int().min(1).refine(Number.isSafeInteger, {
    message: "sequence must be a safe positive integer"
  }),
  serviceName: z.string().trim().min(1).max(100),
  sdkVersion: z.string().trim().min(1).max(40),
  startedAt: isoDate,
  reportedAt: isoDate,
  reportIntervalMs: z.number().int().min(1000).max(3600000),
  isShutdown: z.boolean().optional().default(false),
  counters: z.object({
    eventsCollected: nonNegSafeInt,
    eventsDelivered: nonNegSafeInt,
    eventsDropped: nonNegSafeInt,
    queuedEvents: nonNegSafeInt,
    inFlightEvents: nonNegSafeInt,
    batchAttempts: nonNegSafeInt,
    successfulBatches: nonNegSafeInt,
    failedBatches: nonNegSafeInt,
    retryAttempts: nonNegSafeInt,
    timeouts: nonNegSafeInt.optional().default(0),
    networkFailures: nonNegSafeInt.optional().default(0),
    httpRejections: nonNegSafeInt.optional().default(0),
    consecutiveFailures: nonNegSafeInt
  }),
  droppedByReason: z
    .object({
      queueOverflow: nonNegSafeInt.optional().default(0),
      retryExhausted: nonNegSafeInt.optional().default(0),
      permanentRejection: nonNegSafeInt.optional().default(0),
      shutdownTimeout: nonNegSafeInt.optional().default(0)
    })
    .optional()
    .default({}),
  queue: z
    .object({
      capacity: nonNegSafeInt,
      maxObservedSize: nonNegSafeInt
    })
    .refine((q) => q.maxObservedSize <= q.capacity, {
      message: "maxObservedSize cannot exceed queue capacity"
    }),
  timestamps: z
    .object({
      lastCollectedAt: nullableIsoDate,
      lastSuccessfulDeliveryAt: nullableIsoDate,
      lastFailedDeliveryAt: nullableIsoDate,
      lastFlushAt: nullableIsoDate
    })
    .optional()
    .default({})
});

export const sdkInstanceIdParamSchema = projectIdParamSchema.extend({
  instanceId: z.string().trim().min(8).max(128)
});

export const sdkInstanceListQuerySchema = z.object({
  service: z.string().trim().max(100).optional(),
  healthStatus: z.enum(SDK_HEALTH_STATUSES).optional(),
  sdkVersion: z.string().trim().max(40).optional(),
  search: z.string().trim().max(128).optional(),
  sortBy: z
    .enum(["lastSeenAt", "eventsDropped", "consecutiveFailures", "queuedEvents", "serviceName"])
    .optional()
    .default("lastSeenAt"),
  order: z.enum(["asc", "desc"]).optional().default("desc"),
  page: z.coerce.number().int().min(1).max(1000).optional().default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(SDK_HEALTH_LIMITS.MAX_PAGE_LIMIT)
    .optional()
    .default(SDK_HEALTH_LIMITS.DEFAULT_PAGE_LIMIT)
});
