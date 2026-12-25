import { UptimeMonitor } from "../models/UptimeMonitor.js";
import { UPTIME_LIMITS } from "../config/uptimeDefaults.js";
import { logger } from "../config/logger.js";
import { floorToIntervalSlot } from "../utils/uptimeMetrics.js";
import { executeProbe } from "../services/uptimeProbe.service.js";
import { processScheduledProbeResult } from "../services/uptimeState.service.js";
import { sharedDestinationPolicy } from "../services/uptimeMonitor.service.js";

/**
 * Single-process background uptime probe scheduler.
 * - Uses deterministic interval slots to prevent duplicate checks.
 * - Enforces global and per-project concurrency limits and prevents overlapping probes per monitor.
 * - Never fabricates missed checks after backend downtime.
 */
export function createUptimeScheduler({
  tickIntervalMs = UPTIME_LIMITS.SCHEDULER_TICK_MS,
  globalConcurrency = UPTIME_LIMITS.SCHEDULER_GLOBAL_CONCURRENCY,
  perProjectConcurrency = UPTIME_LIMITS.SCHEDULER_PER_PROJECT_CONCURRENCY,
  batchSize = UPTIME_LIMITS.SCHEDULER_BATCH_SIZE,
  destinationPolicy = sharedDestinationPolicy,
  loadDueMonitors = (now, limit) =>
    UptimeMonitor.find({
      enabled: true,
      $or: [{ nextCheckAt: { $lte: now } }, { nextCheckAt: null }]
    })
      .sort({ nextCheckAt: 1 })
      .limit(limit),
  probeFn = (monitor, opts) => executeProbe(monitor, opts),
  processResultFn = (monitor, result, now) => processScheduledProbeResult(monitor, result, now),
  nowFn = () => new Date()
} = {}) {
  let timer = null;
  let running = false;
  let cycleInFlight = false;
  let activeCyclePromise = null;
  const activeMonitorIds = new Set();
  const activePerProject = new Map();

  function selectRunnableMonitors(dueMonitors, now) {
    const selected = [];
    const projectedCounts = new Map(activePerProject);

    for (const monitor of dueMonitors) {
      const id = monitor._id.toString();
      if (activeMonitorIds.has(id)) continue;

      const projectKey = monitor.projectId.toString();
      const projCount = projectedCounts.get(projectKey) || 0;
      if (projCount >= perProjectConcurrency) continue;

      const slot = floorToIntervalSlot(now, monitor.intervalSeconds || 60);
      if (
        monitor.lastProcessedSlot &&
        new Date(monitor.lastProcessedSlot).getTime() >= slot.getTime()
      ) {
        continue;
      }

      selected.push({ monitor, slot });
      projectedCounts.set(projectKey, projCount + 1);
      if (selected.length >= globalConcurrency) break;
    }

    return selected;
  }

  function runCycle() {
    if (cycleInFlight) {
      return activeCyclePromise;
    }

    cycleInFlight = true;
    activeCyclePromise = (async () => {
      const now = nowFn();
      let executed = 0;
      let errors = 0;

      try {
        const dueMonitors = await loadDueMonitors(now, batchSize);
        const runnable = selectRunnableMonitors(dueMonitors || [], now);
        if (runnable.length === 0) {
          return { executed: 0, errors: 0 };
        }

        await Promise.all(
          runnable.map(async ({ monitor, slot }) => {
            const monitorId = monitor._id.toString();
            const projectKey = monitor.projectId.toString();
            activeMonitorIds.add(monitorId);
            activePerProject.set(projectKey, (activePerProject.get(projectKey) || 0) + 1);

            try {
              const result = await probeFn(monitor, {
                destinationPolicy,
                scheduledAt: slot
              });
              await processResultFn(monitor, result, now);
              executed += 1;
            } catch (err) {
              errors += 1;
              logger.error(
                { monitorId, errName: err?.name, errMessage: err?.message },
                "Uptime probe processing failed"
              );
            } finally {
              activeMonitorIds.delete(monitorId);
              const remaining = (activePerProject.get(projectKey) || 1) - 1;
              if (remaining <= 0) activePerProject.delete(projectKey);
              else activePerProject.set(projectKey, remaining);
            }
          })
        );

        return { executed, errors };
      } catch (err) {
        logger.error(
          { errName: err?.name, errMessage: err?.message },
          "Uptime scheduler cycle failed"
        );
        return { executed, errors: errors + 1 };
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
      logger.info(
        { tickIntervalMs, globalConcurrency, perProjectConcurrency },
        "Uptime scheduler started"
      );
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
      logger.info("Uptime scheduler stopped");
    },
    isRunning() {
      return running;
    }
  };
}
