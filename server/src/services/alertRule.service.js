import { AlertRule } from "../models/AlertRule.js";
import { AppError } from "../utils/AppError.js";
import { ALERT_LIMITS } from "../config/alertDefaults.js";
import { isRecoveryThresholdValid } from "../utils/thresholdEvaluation.js";
import { closeActiveIncidentForRuleChange } from "./incidentLifecycle.service.js";

const EVALUATION_SENSITIVE_FIELDS = [
  "scope",
  "serviceName",
  "method",
  "route",
  "metric",
  "operator",
  "threshold",
  "recoveryThreshold",
  "windowSeconds",
  "evaluationIntervalSeconds",
  "minimumSamples",
  "consecutiveBreaches",
  "consecutiveRecoveries"
];

function serializeRule(rule) {
  return {
    id: rule._id.toString(),
    projectId: rule.projectId.toString(),
    name: rule.name,
    description: rule.description,
    scope: rule.scope,
    serviceName: rule.serviceName,
    method: rule.method,
    route: rule.route,
    metric: rule.metric,
    operator: rule.operator,
    threshold: rule.threshold,
    recoveryThreshold: rule.recoveryThreshold,
    windowSeconds: rule.windowSeconds,
    evaluationIntervalSeconds: rule.evaluationIntervalSeconds,
    minimumSamples: rule.minimumSamples,
    consecutiveBreaches: rule.consecutiveBreaches,
    consecutiveRecoveries: rule.consecutiveRecoveries,
    severity: rule.severity,
    enabled: rule.enabled,
    configurationVersion: rule.configurationVersion,
    evaluationState: rule.evaluationState,
    createdAt: rule.createdAt,
    updatedAt: rule.updatedAt
  };
}

function validateMergedRule(merged) {
  if ((merged.scope === "service" || merged.scope === "endpoint") && !merged.serviceName) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "serviceName is required for service and endpoint scopes"
    );
  }

  if (merged.scope === "endpoint" && (!merged.method || !merged.route)) {
    throw new AppError(400, "VALIDATION_ERROR", "method and route are required for endpoint scope");
  }

  if (
    merged.metric === "request_count" &&
    (merged.operator === "lt" || merged.operator === "lte")
  ) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Less-than operators are not supported for request_count because zero requests are treated as insufficient data. Use Uptime Monitoring to detect offline endpoints."
    );
  }

  if (
    merged.metric === "server_error_rate" &&
    (merged.threshold > 100 || merged.recoveryThreshold > 100)
  ) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Server error rate thresholds must be between 0 and 100"
    );
  }

  if (!isRecoveryThresholdValid(merged.operator, merged.threshold, merged.recoveryThreshold)) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "recoveryThreshold direction is incompatible with operator and threshold"
    );
  }
}

export async function listAlertRules(projectId, filters) {
  const match = { projectId };
  if (typeof filters.enabled === "boolean") match.enabled = filters.enabled;
  if (filters.metric) match.metric = filters.metric;
  if (filters.severity) match.severity = filters.severity;

  const skip = (filters.page - 1) * filters.limit;

  const [rules, totalItems] = await Promise.all([
    AlertRule.find(match).sort({ createdAt: -1 }).skip(skip).limit(filters.limit),
    AlertRule.countDocuments(match)
  ]);

  return {
    items: rules.map(serializeRule),
    pagination: {
      page: filters.page,
      limit: filters.limit,
      totalItems,
      totalPages: Math.ceil(totalItems / filters.limit)
    }
  };
}

export async function createAlertRule(projectId, userId, payload) {
  const currentCount = await AlertRule.countDocuments({ projectId });
  if (currentCount >= ALERT_LIMITS.MAX_RULES_PER_PROJECT) {
    throw new AppError(
      400,
      "RULE_LIMIT_REACHED",
      `A project cannot have more than ${ALERT_LIMITS.MAX_RULES_PER_PROJECT} alert rules`
    );
  }

  const normalized = {
    ...payload,
    serviceName: payload.scope === "project" ? null : payload.serviceName || null,
    method: payload.scope === "endpoint" ? payload.method || null : null,
    route: payload.scope === "endpoint" ? payload.route || null : null
  };

  const rule = await AlertRule.create({
    projectId,
    createdBy: userId,
    ...normalized,
    configurationVersion: 1,
    evaluationState: {
      configurationVersion: 1,
      nextEvaluationAt: new Date(),
      evaluationStatus: "pending"
    }
  });

  return serializeRule(rule);
}

export async function getAlertRule(projectId, ruleId) {
  const rule = await AlertRule.findOne({ _id: ruleId, projectId });
  if (!rule) {
    throw new AppError(404, "RULE_NOT_FOUND", "Alert rule not found");
  }
  return serializeRule(rule);
}

export async function updateAlertRule(projectId, ruleId, userId, updates) {
  const rule = await AlertRule.findOne({ _id: ruleId, projectId });
  if (!rule) {
    throw new AppError(404, "RULE_NOT_FOUND", "Alert rule not found");
  }

  const merged = {
    scope: updates.scope ?? rule.scope,
    serviceName: updates.serviceName !== undefined ? updates.serviceName : rule.serviceName,
    method: updates.method !== undefined ? updates.method : rule.method,
    route: updates.route !== undefined ? updates.route : rule.route,
    metric: updates.metric ?? rule.metric,
    operator: updates.operator ?? rule.operator,
    threshold: updates.threshold ?? rule.threshold,
    recoveryThreshold: updates.recoveryThreshold ?? rule.recoveryThreshold
  };

  if (merged.scope === "project") {
    merged.serviceName = null;
    merged.method = null;
    merged.route = null;
  } else if (merged.scope === "service") {
    merged.method = null;
    merged.route = null;
  }

  validateMergedRule(merged);

  const evaluationChanged = EVALUATION_SENSITIVE_FIELDS.some(
    (field) => updates[field] !== undefined && updates[field] !== rule[field]
  );
  const wasEnabled = rule.enabled;

  Object.assign(rule, updates, {
    serviceName: merged.serviceName,
    method: merged.method,
    route: merged.route
  });

  if (evaluationChanged) {
    rule.configurationVersion += 1;
    rule.evaluationState = {
      configurationVersion: rule.configurationVersion,
      lastEvaluatedAt: null,
      nextEvaluationAt: new Date(),
      lastEvaluationSlot: null,
      lastMetricValue: null,
      lastSampleCount: 0,
      breachCount: 0,
      recoveryCount: 0,
      evaluationStatus: "pending",
      lastErrorAt: null
    };

    await closeActiveIncidentForRuleChange(projectId, rule._id, {
      timelineType: "rule_config_changed",
      reason: "Closed due to alert rule configuration update",
      actorId: userId
    });
  } else if (wasEnabled && rule.enabled === false) {
    await closeActiveIncidentForRuleChange(projectId, rule._id, {
      timelineType: "rule_disabled",
      reason: "Closed because the alert rule was disabled",
      actorId: userId
    });
  }

  await rule.save();
  return serializeRule(rule);
}

export async function setAlertRuleStatus(projectId, ruleId, userId, enabled) {
  const rule = await AlertRule.findOne({ _id: ruleId, projectId });
  if (!rule) {
    throw new AppError(404, "RULE_NOT_FOUND", "Alert rule not found");
  }

  rule.enabled = enabled;
  if (enabled) {
    rule.evaluationState.nextEvaluationAt = new Date();
  } else {
    await closeActiveIncidentForRuleChange(projectId, rule._id, {
      timelineType: "rule_disabled",
      reason: "Closed because the alert rule was disabled",
      actorId: userId
    });
  }

  await rule.save();
  return serializeRule(rule);
}

export async function deleteAlertRule(projectId, ruleId, userId) {
  const rule = await AlertRule.findOne({ _id: ruleId, projectId });
  if (!rule) {
    throw new AppError(404, "RULE_NOT_FOUND", "Alert rule not found");
  }

  // Preserve historical incidents; close any active one as a config change.
  await closeActiveIncidentForRuleChange(projectId, rule._id, {
    timelineType: "rule_deleted",
    reason: "Closed because the alert rule was deleted",
    actorId: userId
  });

  await rule.deleteOne();
  return { deleted: true };
}
