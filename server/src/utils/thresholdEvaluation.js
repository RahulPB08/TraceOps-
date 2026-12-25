export function evaluateCondition(value, operator, threshold) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return false;
  }

  switch (operator) {
    case "gt":
      return value > threshold;
    case "gte":
      return value >= threshold;
    case "lt":
      return value < threshold;
    case "lte":
      return value <= threshold;
    default:
      return false;
  }
}

/**
 * Evaluate whether a metric has recovered past the hysteresis recovery threshold.
 * High-value alerts (gt/gte) recover at `<= recoveryThreshold`; low-value alerts (lt/lte) recover at `>= recoveryThreshold`.
 */
export function evaluateRecoveryCondition(value, operator, recoveryThreshold) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return false;
  }

  if (operator === "gt" || operator === "gte") {
    return value <= recoveryThreshold;
  }

  if (operator === "lt" || operator === "lte") {
    return value >= recoveryThreshold;
  }

  return false;
}

export function isRecoveryThresholdValid(operator, threshold, recoveryThreshold) {
  if (
    typeof threshold !== "number" ||
    typeof recoveryThreshold !== "number" ||
    !Number.isFinite(threshold) ||
    !Number.isFinite(recoveryThreshold)
  ) {
    return false;
  }

  if (operator === "gt" || operator === "gte") {
    return recoveryThreshold <= threshold;
  }

  if (operator === "lt" || operator === "lte") {
    return recoveryThreshold >= threshold;
  }

  return false;
}

export function isWorseValue(candidate, existing, operator) {
  if (typeof existing !== "number" || !Number.isFinite(existing)) {
    return true;
  }
  if (typeof candidate !== "number" || !Number.isFinite(candidate)) {
    return false;
  }

  if (operator === "lt" || operator === "lte") {
    return candidate < existing;
  }

  return candidate > existing;
}

export function computeEvaluationSlot(now, intervalSeconds) {
  const intervalMs = Math.max(1, intervalSeconds) * 1000;
  return new Date(Math.floor(now.getTime() / intervalMs) * intervalMs);
}

export function formatOperatorSymbol(operator) {
  switch (operator) {
    case "gt":
      return ">";
    case "gte":
      return ">=";
    case "lt":
      return "<";
    case "lte":
      return "<=";
    default:
      return operator;
  }
}

export function getMetricUnit(metric) {
  if (metric === "server_error_rate") return "%";
  if (metric === "avg_latency" || metric === "p95_latency") return "ms";
  return "req";
}
