import { AlertRule } from "../models/AlertRule.js";
import { calculateMetric } from "./metricEvaluation.service.js";
import {
  findActiveIncident,
  openOrUpdateIncident,
  recordIncidentRecoveryProgress,
  recordIncidentRecoveryInterrupted,
  resolveIncidentAutomatically
} from "./incidentLifecycle.service.js";
import {
  evaluateCondition,
  evaluateRecoveryCondition,
  computeEvaluationSlot
} from "../utils/thresholdEvaluation.js";

/**
 * Evaluate a single alert rule for the current deterministic slot.
 * - Never double-increments counters if the same slot is processed twice.
 * - Resets stale counters automatically when configurationVersion changes.
 * - Treats insufficient_data conservatively (never opens or auto-resolves incidents).
 */
export async function evaluateRule(rule, now = new Date()) {
  const slot = computeEvaluationSlot(now, rule.evaluationIntervalSeconds);
  const state = rule.evaluationState || {};

  // Guard against processing the same scheduled evaluation slot more than once.
  if (state.lastEvaluationSlot && new Date(state.lastEvaluationSlot).getTime() === slot.getTime()) {
    return { status: "skipped_duplicate_slot", slot };
  }

  const versionMismatch = state.configurationVersion !== rule.configurationVersion;
  let breachCount = versionMismatch ? 0 : state.breachCount || 0;
  let recoveryCount = versionMismatch ? 0 : state.recoveryCount || 0;

  const from = new Date(now.getTime() - rule.windowSeconds * 1000);
  const metricResult = await calculateMetric(rule, { from, to: now });
  const nextEvaluationAt = new Date(slot.getTime() + rule.evaluationIntervalSeconds * 1000);

  let evaluationStatus = "healthy";
  let incidentAction = "none";

  // Insufficient data policy: suspend counters without opening or resolving incidents.
  if (metricResult.sampleCount < rule.minimumSamples || metricResult.value === null) {
    evaluationStatus = "insufficient_data";
  } else {
    const activeIncident = await findActiveIncident(rule.projectId, rule._id);
    const isBreached = evaluateCondition(metricResult.value, rule.operator, rule.threshold);
    const isRecovered = evaluateRecoveryCondition(
      metricResult.value,
      rule.operator,
      rule.recoveryThreshold
    );

    if (activeIncident) {
      if (isRecovered) {
        const startedRecovery = recoveryCount === 0;
        recoveryCount += 1;
        breachCount = 0;

        if (recoveryCount >= rule.consecutiveRecoveries) {
          await resolveIncidentAutomatically(activeIncident, {
            value: metricResult.value,
            sampleCount: metricResult.sampleCount,
            now
          });
          recoveryCount = 0;
          evaluationStatus = "healthy";
          incidentAction = "resolved";
        } else {
          await recordIncidentRecoveryProgress(activeIncident, {
            value: metricResult.value,
            sampleCount: metricResult.sampleCount,
            relatedTraceIds: metricResult.relatedTraceIds,
            startedRecovery,
            now
          });
          evaluationStatus = "recovering";
          incidentAction = "recovering";
        }
      } else {
        const interrupted = recoveryCount > 0;
        recoveryCount = 0;
        if (isBreached) {
          breachCount += 1;
        }

        if (interrupted) {
          await recordIncidentRecoveryInterrupted(activeIncident, {
            value: metricResult.value,
            sampleCount: metricResult.sampleCount,
            relatedTraceIds: metricResult.relatedTraceIds,
            operator: rule.operator,
            now
          });
        } else {
          await openOrUpdateIncident(
            rule,
            {
              value: metricResult.value,
              sampleCount: metricResult.sampleCount,
              breachCount,
              relatedTraceIds: metricResult.relatedTraceIds,
              from
            },
            now
          );
        }

        // Incident is active and the value has not reached the recovery threshold.
        evaluationStatus = "breached";
        incidentAction = "updated";
      }
    } else if (isBreached) {
      breachCount += 1;
      recoveryCount = 0;
      evaluationStatus = "breached";

      if (breachCount >= rule.consecutiveBreaches) {
        const { created } = await openOrUpdateIncident(
          rule,
          {
            value: metricResult.value,
            sampleCount: metricResult.sampleCount,
            breachCount,
            relatedTraceIds: metricResult.relatedTraceIds,
            from
          },
          now
        );
        incidentAction = created ? "created" : "updated";
      }
    } else {
      breachCount = 0;
      recoveryCount = 0;
      evaluationStatus = "healthy";
    }
  }

  await AlertRule.updateOne(
    { _id: rule._id, configurationVersion: rule.configurationVersion },
    {
      $set: {
        "evaluationState.configurationVersion": rule.configurationVersion,
        "evaluationState.lastEvaluatedAt": now,
        "evaluationState.nextEvaluationAt": nextEvaluationAt,
        "evaluationState.lastEvaluationSlot": slot,
        "evaluationState.lastMetricValue": metricResult.value,
        "evaluationState.lastSampleCount": metricResult.sampleCount,
        "evaluationState.breachCount": breachCount,
        "evaluationState.recoveryCount": recoveryCount,
        "evaluationState.evaluationStatus": evaluationStatus
      }
    }
  );

  return {
    status: evaluationStatus,
    incidentAction,
    value: metricResult.value,
    sampleCount: metricResult.sampleCount,
    breachCount,
    recoveryCount,
    slot
  };
}

export async function previewAlertRule(projectId, config, now = new Date()) {
  const from = new Date(now.getTime() - config.windowSeconds * 1000);
  const metricResult = await calculateMetric({ ...config, projectId }, { from, to: now });
  const sufficientData =
    metricResult.sampleCount >= config.minimumSamples && metricResult.value !== null;
  const conditionMet = sufficientData
    ? evaluateCondition(metricResult.value, config.operator, config.threshold)
    : false;

  return {
    metric: config.metric,
    operator: config.operator,
    threshold: config.threshold,
    recoveryThreshold: config.recoveryThreshold,
    calculatedValue: metricResult.value,
    sampleCount: metricResult.sampleCount,
    minimumSamples: config.minimumSamples,
    sufficientData,
    conditionMet,
    sampled: metricResult.sampled,
    window: {
      from: from.toISOString(),
      to: now.toISOString(),
      windowSeconds: config.windowSeconds
    }
  };
}
