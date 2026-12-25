import { z } from "zod";
import { DEPENDENCY_QUERY_LIMITS } from "../config/healthThresholds.js";

const OBJECT_ID_REGEX = /^[a-fA-F0-9]{24}$/;
const VALID_RANGES = ["15m", "1h", "24h", "7d"];
const VALID_HEALTH_STATUSES = ["healthy", "warning", "critical", "unknown"];

const isoDateParam = z
  .string()
  .datetime({ offset: true })
  .transform((value) => new Date(value));

const timeWindowFields = {
  range: z.enum(VALID_RANGES).optional(),
  from: isoDateParam.optional(),
  to: isoDateParam.optional()
};

function refineTimeWindow(value, ctx) {
  if ((value.from && !value.to) || (!value.from && value.to)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Both 'from' and 'to' timestamps must be provided together"
    });
    return;
  }

  if (value.from && value.to) {
    if (value.from >= value.to) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "'from' must be earlier than 'to'"
      });
      return;
    }

    const maxWindowMs = DEPENDENCY_QUERY_LIMITS.MAX_RANGE_DAYS * 24 * 60 * 60 * 1000;
    if (value.to.getTime() - value.from.getTime() > maxWindowMs) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Time range cannot exceed ${DEPENDENCY_QUERY_LIMITS.MAX_RANGE_DAYS} days`
      });
    }
  }
}

export const serviceNameParamSchema = z.object({
  projectId: z.string().regex(OBJECT_ID_REGEX, "Invalid project ID format"),
  serviceName: z.string().trim().min(1, "Service name is required").max(100)
});

export const dependencyGraphQuerySchema = z
  .object({
    ...timeWindowFields,
    service: z.string().trim().min(1).max(100).optional(),
    minRequests: z.coerce.number().int().min(1).optional(),
    healthStatus: z.enum(VALID_HEALTH_STATUSES).optional()
  })
  .superRefine(refineTimeWindow);

export const serviceDetailQuerySchema = z
  .object({
    ...timeWindowFields
  })
  .superRefine(refineTimeWindow);

export const dependencyDetailsQuerySchema = z
  .object({
    ...timeWindowFields,
    source: z.string({ required_error: "source service is required" }).trim().min(1).max(100),
    target: z.string({ required_error: "target service is required" }).trim().min(1).max(100),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(DEPENDENCY_QUERY_LIMITS.MAX_INTERACTION_LIMIT)
      .default(DEPENDENCY_QUERY_LIMITS.DEFAULT_INTERACTION_LIMIT)
  })
  .superRefine(refineTimeWindow);
