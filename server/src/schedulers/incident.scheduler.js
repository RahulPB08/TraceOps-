import { AlertRule } from "../models/AlertRule.js";
import { evaluateRule } from "../services/ruleEvaluation.service.js";
import { logger } from "../config/logger.js";
import { ALERT_LIMITS } from "../config/alertDefaults.js";

/**
 * Run async worker tasks with bounded concurrency.
 */
async function runWithConcurrency(items, concurrency, worker) {
  let cursor = 0;
  const results = [];

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const currentIndex = cursor;
      cursor += 1;
      results[currentIndex] = await worker(items[currentIndex]);
    }
  });

  await Promise.all(workers);
  return results;
}

/**
 * Single-process background incident evaluation scheduler.
 * Schedules the next tick only after the current cycle finishes (no overlapping setInterval).
 */
export function createIncidentScheduler({
  tickIntervalMs = ALERT_LIMITS.SCHEDULER_TICK_MS,
  concurrency = ALERT_LIMITS.SCHEDULER_CONCURRENCY,
  batchSize = ALERT_LIMITS.SCHEDULER_BATCH_SIZE,
  loadDueRules = (now, limit) =>
    AlertRule.find({
      enabled: true,
      $or: [
        { "evaluationState.nextEvaluationAt": { $lte: now } },
        { "evaluationState.nextEvaluationAt": null }
      ]
    })
      .sort({ "evaluationState.nextEvaluationAt": 1 })
      .limit(limit),
  evaluateFn = evaluateRule,
  recordRuleError = (ruleId, now) =>
    AlertRule.updateOne(
      { _id: ruleId },
      {
        $set: {
          "evaluationState.evaluationStatus": "error",
          "evaluationState.lastErrorAt": now,
          "evaluationState.nextEvaluationAt": new Date(now.getTime() + tickIntervalMs)
        }
      }
    ),
  nowFn = () => new Date()
} = {}) {
  let timer = null;
  let running = false;
  let cycleInFlight = false;
  let activeCyclePromise = null;

  function runCycle() {
    if (cycleInFlight) {
      return activeCyclePromise;
    }

    cycleInFlight = true;
    activeCyclePromise = (async () => {
      const now = nowFn();
      try {
        const dueRules = await loadDueRules(now, batchSize);
        if (!dueRules || dueRules.length === 0) {
          return { evaluated: 0, errors: 0 };
        }

        let evaluated = 0;
        let errors = 0;

        await runWithConcurrency(dueRules, concurrency, async (rule) => {
          try {
            await evaluateFn(rule, now);
            evaluated += 1;
          } catch (err) {
            errors += 1;
            logger.error(
              { ruleId: rule._id?.toString(), errName: err?.name, errMessage: err?.message },
              "Alert rule evaluation failed"
            );
            try {
              await recordRuleError(rule._id, now);
            } catch {
              // Avoid crashing the scheduler if error state persistence fails.
            }
          }
        });

        return { evaluated, errors };
      } catch (err) {
        logger.error(
          { errName: err?.name, errMessage: err?.message },
          "Incident scheduler cycle failed"
        );
        return { evaluated: 0, errors: 1 };
      } finally {
        cycleInFlight = false;
        activeCyclePromise = null;
      }
    })();

    return activeCyclePromise;
  }

  function scheduleNext() {
    if (!running) return;
    timer = setTimeout(async () => {
      await runCycle();
      scheduleNext();
    }, tickIntervalMs);
    timer.unref?.();
  }

  return {
    start() {
      if (running) return;
      running = true;
      logger.info({ tickIntervalMs, concurrency }, "Incident scheduler started");
      scheduleNext();
    },
    runCycle,
    async stop() {
      running = false;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (activeCyclePromise) {
        await activeCyclePromise;
      }
      logger.info("Incident scheduler stopped");
    },
    isRunning() {
      return running;
    }
  };
}
