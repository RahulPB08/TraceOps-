import { z } from "zod";
import {
  ALERT_METRICS,
  ALERT_OPERATORS,
  ALERT_SCOPES,
  ALERT_SEVERITIES,
  ALERT_LIMITS,
  VALID_HTTP_METHODS
} from "../config/alertDefaults.js";
import { isRecoveryThresholdValid } from "../utils/thresholdEvaluation.js";

const OBJECT_ID_REGEX = /^[a-fA-F0-9]{24}$/;

export const ruleIdParamSchema = z.object({
  projectId: z.string().regex(OBJECT_ID_REGEX, "Invalid project ID format"),
  ruleId: z.string().regex(OBJECT_ID_REGEX, "Invalid rule ID format")
});

const baseRuleFields = {
  name: z.string().trim().min(2, "Rule name must be at least 2 characters").max(120),
  description: z.string().trim().max(500).optional().default(""),
  scope: z.enum(ALERT_SCOPES),
  serviceName: z.string().trim().min(1).max(100).nullable().optional(),
  method: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .pipe(z.enum(VALID_HTTP_METHODS))
    .nullable()
    .optional(),
  route: z.string().trim().min(1).max(256).nullable().optional(),
  metric: z.enum(ALERT_METRICS),
  operator: z.enum(ALERT_OPERATORS),
  threshold: z.number().finite().min(0),
  recoveryThreshold: z.number().finite().min(0),
  windowSeconds: z
    .number()
    .int()
    .min(ALERT_LIMITS.MIN_WINDOW_SECONDS)
    .max(ALERT_LIMITS.MAX_WINDOW_SECONDS)
    .default(300),
  evaluationIntervalSeconds: z
    .number()
    .int()
    .min(ALERT_LIMITS.MIN_EVALUATION_INTERVAL_SECONDS)
    .max(ALERT_LIMITS.MAX_EVALUATION_INTERVAL_SECONDS)
    .default(30),
  minimumSamples: z.number().int().min(1).max(ALERT_LIMITS.MAX_MINIMUM_SAMPLES).default(20),
  consecutiveBreaches: z.number().int().min(1).max(ALERT_LIMITS.MAX_CONSECUTIVE_COUNT).default(2),
  consecutiveRecoveries: z.number().int().min(1).max(ALERT_LIMITS.MAX_CONSECUTIVE_COUNT).default(2),
  severity: z.enum(ALERT_SEVERITIES).default("warning"),
  enabled: z.boolean().default(true)
};

function refineRuleConfig(rule, ctx) {
  if ((rule.scope === "service" || rule.scope === "endpoint") && !rule.serviceName) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["serviceName"],
      message: "serviceName is required for service and endpoint scopes"
    });
  }

  if (rule.scope === "endpoint") {
    if (!rule.method) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["method"],
        message: "HTTP method is required for endpoint scope"
      });
    }
    if (!rule.route) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["route"],
        message: "Normalized route is required for endpoint scope"
      });
    }
  }

  if (rule.metric === "request_count" && (rule.operator === "lt" || rule.operator === "lte")) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["operator"],
      message:
        "Less-than operators are not supported for request_count because zero requests are treated as insufficient data. Use Uptime Monitoring to detect offline endpoints."
    });
  }

  if (
    rule.metric === "server_error_rate" &&
    (rule.threshold > 100 || rule.recoveryThreshold > 100)
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["threshold"],
      message: "Server error rate thresholds must be between 0 and 100"
    });
  }

  if (!isRecoveryThresholdValid(rule.operator, rule.threshold, rule.recoveryThreshold)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["recoveryThreshold"],
      message:
        rule.operator === "gt" || rule.operator === "gte"
          ? "Recovery threshold must be less than or equal to trigger threshold"
          : "Recovery threshold must be greater than or equal to trigger threshold"
    });
  }
}

export const createAlertRuleSchema = z.object(baseRuleFields).superRefine(refineRuleConfig);

export const updateAlertRuleSchema = z
  .object({
    name: baseRuleFields.name.optional(),
    description: z.string().trim().max(500).optional(),
    scope: baseRuleFields.scope.optional(),
    serviceName: baseRuleFields.serviceName,
    method: baseRuleFields.method,
    route: baseRuleFields.route,
    metric: baseRuleFields.metric.optional(),
    operator: baseRuleFields.operator.optional(),
    threshold: baseRuleFields.threshold.optional(),
    recoveryThreshold: baseRuleFields.recoveryThreshold.optional(),
    windowSeconds: z
      .number()
      .int()
      .min(ALERT_LIMITS.MIN_WINDOW_SECONDS)
      .max(ALERT_LIMITS.MAX_WINDOW_SECONDS)
      .optional(),
    evaluationIntervalSeconds: z
      .number()
      .int()
      .min(ALERT_LIMITS.MIN_EVALUATION_INTERVAL_SECONDS)
      .max(ALERT_LIMITS.MAX_EVALUATION_INTERVAL_SECONDS)
      .optional(),
    minimumSamples: z.number().int().min(1).max(ALERT_LIMITS.MAX_MINIMUM_SAMPLES).optional(),
    consecutiveBreaches: z.number().int().min(1).max(ALERT_LIMITS.MAX_CONSECUTIVE_COUNT).optional(),
    consecutiveRecoveries: z
      .number()
      .int()
      .min(1)
      .max(ALERT_LIMITS.MAX_CONSECUTIVE_COUNT)
      .optional(),
    severity: z.enum(ALERT_SEVERITIES).optional(),
    enabled: z.boolean().optional()
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided to update"
  });

export const toggleAlertRuleStatusSchema = z.object({
  enabled: z.boolean()
});

export const previewAlertRuleSchema = z
  .object({
    scope: baseRuleFields.scope,
    serviceName: baseRuleFields.serviceName,
    method: baseRuleFields.method,
    route: baseRuleFields.route,
    metric: baseRuleFields.metric,
    operator: baseRuleFields.operator,
    threshold: baseRuleFields.threshold,
    recoveryThreshold: baseRuleFields.recoveryThreshold,
    windowSeconds: baseRuleFields.windowSeconds,
    minimumSamples: baseRuleFields.minimumSamples
  })
  .superRefine(refineRuleConfig);

export const listAlertRulesQuerySchema = z.object({
  enabled: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  metric: z.enum(ALERT_METRICS).optional(),
  severity: z.enum(ALERT_SEVERITIES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20)
});
