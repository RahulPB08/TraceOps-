import { z } from "zod";
import { ALERT_METRICS, ALERT_SEVERITIES } from "../config/alertDefaults.js";

const OBJECT_ID_REGEX = /^[a-fA-F0-9]{24}$/;
const VALID_RANGES = ["15m", "1h", "24h", "7d"];

export const incidentIdParamSchema = z.object({
  projectId: z.string().regex(OBJECT_ID_REGEX, "Invalid project ID format"),
  incidentId: z.string().regex(OBJECT_ID_REGEX, "Invalid incident ID format")
});

export const listIncidentsQuerySchema = z.object({
  range: z.enum(VALID_RANGES).default("7d"),
  status: z.enum(["open", "acknowledged", "resolved"]).optional(),
  severity: z.enum(ALERT_SEVERITIES).optional(),
  service: z.string().trim().min(1).max(100).optional(),
  metric: z.enum(ALERT_METRICS).optional(),
  search: z.string().trim().max(120).optional(),
  sortBy: z.enum(["detectedAt", "startedAt", "severity", "durationMs"]).default("detectedAt"),
  order: z.enum(["asc", "desc"]).default("desc"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20)
});

export const incidentOverviewQuerySchema = z.object({
  range: z.enum(VALID_RANGES).default("7d")
});

export const resolveIncidentSchema = z.object({
  reason: z.string().trim().max(300).optional()
});
