import crypto from "node:crypto";
import { NotificationEvent } from "../models/NotificationEvent.js";
import { NotificationDelivery } from "../models/NotificationDelivery.js";
import { NOTIFICATION_LIMITS } from "../config/notificationDefaults.js";
import { logger } from "../config/logger.js";
import { routeNotificationEvent } from "../services/notificationRouting.service.js";
import {
  processClaimedDelivery,
  sharedWebhookDestinationPolicy
} from "../services/notificationDelivery.service.js";

/**
 * Single-process durable notification worker:
 * 1. Routes pending NotificationEvent outbox records into NotificationDelivery jobs.
 * 2. Recovers expired processing leases.
 * 3. Atomically claims eligible deliveries and executes secure webhook transport.
 */
export function createNotificationWorker({
  tickIntervalMs = NOTIFICATION_LIMITS.WORKER_TICK_MS,
  batchSize = NOTIFICATION_LIMITS.WORKER_BATCH_SIZE,
  globalConcurrency = NOTIFICATION_LIMITS.WORKER_GLOBAL_CONCURRENCY,
  leaseDurationMs = NOTIFICATION_LIMITS.LEASE_DURATION_MS,
  workerId = `worker-${crypto.randomUUID().slice(0, 8)}`,
  destinationPolicy = sharedWebhookDestinationPolicy,
  nowFn = () => new Date()
} = {}) {
  let timer = null;
  let running = false;
  let cycleInFlight = false;
  let activeCyclePromise = null;

  async function routePendingEvents(now) {
    const events = await NotificationEvent.find({
      routingStatus: "pending",
      nextRoutingAttemptAt: { $lte: now }
    })
      .sort({ occurredAt: 1 })
      .limit(batchSize)
      .lean();

    let routed = 0;
    for (const evt of events) {
      try {
        await routeNotificationEvent(evt, now);
        routed += 1;
      } catch (err) {
        logger.error(
          { eventId: evt.eventId, errName: err?.name, errMessage: err?.message },
          "Notification event routing failed"
        );
        await NotificationEvent.updateOne(
          { _id: evt._id },
          {
            $inc: { routingAttempts: 1 },
            $set: {
              nextRoutingAttemptAt: new Date(now.getTime() + 30000)
            }
          }
        );
      }
    }
    return routed;
  }

  async function recoverExpiredLeases(now) {
    await NotificationDelivery.updateMany(
      {
        status: "processing",
        leaseExpiresAt: { $lte: now }
      },
      {
        $set: {
          status: "retry_scheduled",
          leaseOwner: null,
          leaseExpiresAt: null,
          nextAttemptAt: now
        }
      }
    );
  }

  async function claimNextDelivery(now) {
    return NotificationDelivery.findOneAndUpdate(
      {
        status: { $in: ["pending", "retry_scheduled"] },
        nextAttemptAt: { $lte: now }
      },
      {
        $set: {
          status: "processing",
          leaseOwner: workerId,
          leaseExpiresAt: new Date(now.getTime() + leaseDurationMs)
        }
      },
      {
        sort: { nextAttemptAt: 1 },
        new: true
      }
    );
  }

  function runCycle() {
    if (cycleInFlight) return activeCyclePromise;

    cycleInFlight = true;
    activeCyclePromise = (async () => {
      const now = nowFn();
      let routed = 0;
      let processed = 0;
      let errors = 0;

      try {
        routed = await routePendingEvents(now);
        await recoverExpiredLeases(now);

        const claimed = [];
        for (let i = 0; i < globalConcurrency; i += 1) {
          const next = await claimNextDelivery(now);
          if (!next) break;
          claimed.push(next);
        }

        await Promise.all(
          claimed.map(async (delivery) => {
            try {
              await processClaimedDelivery(delivery, { destinationPolicy, now });
              processed += 1;
            } catch (err) {
              errors += 1;
              logger.error(
                {
                  deliveryId: delivery._id?.toString(),
                  errName: err?.name,
                  errMessage: err?.message
                },
                "Notification delivery processing failed"
              );
              await NotificationDelivery.updateOne(
                { _id: delivery._id },
                {
                  $set: {
                    status: "retry_scheduled",
                    leaseOwner: null,
                    leaseExpiresAt: null,
                    nextAttemptAt: new Date(now.getTime() + 30000)
                  }
                }
              );
            }
          })
        );

        return { routed, processed, errors };
      } catch (err) {
        logger.error(
          { errName: err?.name, errMessage: err?.message },
          "Notification worker cycle failed"
        );
        return { routed, processed, errors: errors + 1 };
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
      logger.info({ workerId, tickIntervalMs, globalConcurrency }, "Notification worker started");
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
      logger.info("Notification worker stopped");
    },
    isRunning() {
      return running;
    }
  };
}
