import { describe, it, expect } from "vitest";
import {
  evaluateCondition,
  evaluateRecoveryCondition,
  isRecoveryThresholdValid,
  isWorseValue,
  computeEvaluationSlot
} from "../../src/utils/thresholdEvaluation.js";

describe("thresholdEvaluation utilities", () => {
  it("evaluates gt, gte, lt, lte operators with exact boundary checks", () => {
    expect(evaluateCondition(5, "gt", 5)).toBe(false);
    expect(evaluateCondition(5.01, "gt", 5)).toBe(true);
    expect(evaluateCondition(5, "gte", 5)).toBe(true);
    expect(evaluateCondition(4.99, "gte", 5)).toBe(false);
    expect(evaluateCondition(10, "lt", 10)).toBe(false);
    expect(evaluateCondition(9.9, "lt", 10)).toBe(true);
    expect(evaluateCondition(10, "lte", 10)).toBe(true);
    expect(evaluateCondition(NaN, "gt", 5)).toBe(false);
  });

  it("validates hysteresis recovery threshold direction and recovery checks", () => {
    expect(isRecoveryThresholdValid("gt", 5, 3)).toBe(true);
    expect(isRecoveryThresholdValid("gt", 5, 5)).toBe(true);
    expect(isRecoveryThresholdValid("gt", 5, 6)).toBe(false);

    expect(isRecoveryThresholdValid("lt", 10, 15)).toBe(true);
    expect(isRecoveryThresholdValid("lt", 10, 5)).toBe(false);

    expect(evaluateRecoveryCondition(3, "gt", 3)).toBe(true);
    expect(evaluateRecoveryCondition(3.5, "gt", 3)).toBe(false);
    expect(evaluateRecoveryCondition(15, "lt", 15)).toBe(true);
    expect(evaluateRecoveryCondition(12, "lt", 15)).toBe(false);
  });

  it("tracks worse peak values according to operator direction", () => {
    expect(isWorseValue(8, 5, "gt")).toBe(true);
    expect(isWorseValue(4, 5, "gt")).toBe(false);
    expect(isWorseValue(2, 5, "lt")).toBe(true);
    expect(isWorseValue(7, 5, "lt")).toBe(false);
  });

  it("computes deterministic evaluation slots rounded down to interval", () => {
    const t1 = new Date("2026-12-25T10:00:12.000Z");
    const t2 = new Date("2026-12-25T10:00:29.999Z");
    const t3 = new Date("2026-12-25T10:00:30.000Z");

    expect(computeEvaluationSlot(t1, 30).toISOString()).toBe("2026-12-25T10:00:00.000Z");
    expect(computeEvaluationSlot(t2, 30).toISOString()).toBe("2026-12-25T10:00:00.000Z");
    expect(computeEvaluationSlot(t3, 30).toISOString()).toBe("2026-12-25T10:00:30.000Z");
  });
});
