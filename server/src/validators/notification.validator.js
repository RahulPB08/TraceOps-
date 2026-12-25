import { z } from "zod";
import {
  NOTIFICATION_PROVIDERS,
  NOTIFICATION_EVENT_TYPES,
  NOTIFICATION_SEVERITIES,
  NOTIFICATION_SOURCE_TYPES,
  DELIVERY_STATUSES,
  NOTIFICATION_LIMITS
} from "../config/notificationDefaults.js";
import { projectIdParamSchema } from "./project.validator.js";

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

export const integrationIdParamSchema = projectIdParamSchema.extend({
  integrationId: z.string().regex(objectIdRegex, "Invalid integrationId")
});

export const deliveryIdParamSchema = projectIdParamSchema.extend({
  deliveryId: z.string().regex(objectIdRegex, "Invalid deliveryId")
});

export const incidentNotificationsParamSchema = projectIdParamSchema.extend({
  incidentId: z.string().regex(objectIdRegex, "Invalid incidentId")
});

export const createIntegrationSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(400).optional().default(""),
  provider: z.enum(NOTIFICATION_PROVIDERS),
  webhookUrl: z.string().trim().min(1).max(NOTIFICATION_LIMITS.MAX_URL_LENGTH),
  signingSecret: z.string().trim().min(8).max(200).optional().nullable(),
  eventTypes: z
    .array(z.enum(NOTIFICATION_EVENT_TYPES))
    .min(1, "Select at least one notification event type")
    .transform((arr) => Array.from(new Set(arr))),
  minimumSeverity: z.enum(NOTIFICATION_SEVERITIES).optional().default("warning"),
  serviceNames: z
    .array(z.string().trim().min(1).max(100))
    .max(50)
    .optional()
    .default([])
    .transform((arr) => Array.from(new Set(arr))),
  sourceTypes: z
    .array(z.enum(NOTIFICATION_SOURCE_TYPES))
    .optional()
    .default([...NOTIFICATION_SOURCE_TYPES])
    .transform((arr) => Array.from(new Set(arr))),
  enabled: z.boolean().optional().default(true)
});

export const updateIntegrationSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(400).optional(),
    webhookUrl: z.string().trim().min(1).max(NOTIFICATION_LIMITS.MAX_URL_LENGTH).optional(),
    signingSecret: z.union([z.string().trim().min(8).max(200), z.literal(""), z.null()]).optional(),
    eventTypes: z
      .array(z.enum(NOTIFICATION_EVENT_TYPES))
      .min(1)
      .transform((arr) => Array.from(new Set(arr)))
      .optional(),
    minimumSeverity: z.enum(NOTIFICATION_SEVERITIES).optional(),
    serviceNames: z
      .array(z.string().trim().min(1).max(100))
      .max(50)
      .transform((arr) => Array.from(new Set(arr)))
      .optional(),
    sourceTypes: z
      .array(z.enum(NOTIFICATION_SOURCE_TYPES))
      .transform((arr) => Array.from(new Set(arr)))
      .optional()
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update"
  });

export const integrationStatusSchema = z.object({
  enabled: z.boolean()
});

export const deliveryOverviewQuerySchema = z.object({
  range: z.enum(["1h", "24h", "7d"]).optional().default("7d")
});

export const deliveryListQuerySchema = z.object({
  range: z.enum(["1h", "24h", "7d"]).optional().default("7d"),
  provider: z.enum(NOTIFICATION_PROVIDERS).optional(),
  integrationId: z.string().regex(objectIdRegex).optional(),
  incidentId: z.string().regex(objectIdRegex).optional(),
  eventType: z.enum(NOTIFICATION_EVENT_TYPES).optional(),
  status: z.enum(DELIVERY_STATUSES).optional(),
  sortBy: z.enum(["createdAt", "lastAttemptAt", "attemptCount"]).optional().default("createdAt"),
  order: z.enum(["asc", "desc"]).optional().default("desc"),
  page: z.coerce.number().int().min(1).max(1000).optional().default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(NOTIFICATION_LIMITS.MAX_PAGE_LIMIT)
    .optional()
    .default(NOTIFICATION_LIMITS.DEFAULT_PAGE_LIMIT)
});
