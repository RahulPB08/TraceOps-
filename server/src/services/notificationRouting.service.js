import { NotificationIntegration } from "../models/NotificationIntegration.js";
import { NotificationDelivery } from "../models/NotificationDelivery.js";
import { NotificationEvent } from "../models/NotificationEvent.js";
import { NOTIFICATION_LIMITS, SEVERITY_RANK } from "../config/notificationDefaults.js";

/**
 * Pure filter check matching an incident notification snapshot against an integration config.
 * - Empty serviceNames matches all services (including project-wide incidents).
 * - Empty sourceTypes matches all supported source types.
 */
export function matchesIntegration(integration, event) {
  if (!integration?.enabled) return false;

  if (!Array.isArray(integration.eventTypes) || !integration.eventTypes.includes(event.eventType)) {
    return false;
  }

  const snapshot = event.incidentSnapshot || {};
  const minRank = SEVERITY_RANK[integration.minimumSeverity] ?? 1;
  const incidentRank = SEVERITY_RANK[snapshot.severity] ?? 1;
  if (incidentRank < minRank) {
    return false;
  }

  if (Array.isArray(integration.serviceNames) && integration.serviceNames.length > 0) {
    if (!snapshot.serviceName || !integration.serviceNames.includes(snapshot.serviceName)) {
      return false;
    }
  }

  if (Array.isArray(integration.sourceTypes) && integration.sourceTypes.length > 0) {
    const sourceType = snapshot.sourceType || "alert_rule";
    if (!integration.sourceTypes.includes(sourceType)) {
      return false;
    }
  }

  return true;
}

export async function routeNotificationEvent(event, now = new Date()) {
  const integrations = await NotificationIntegration.find({
    projectId: event.projectId,
    enabled: true
  }).lean();

  const matching = integrations.filter((integration) => matchesIntegration(integration, event));

  let created = 0;
  let duplicates = 0;
  let suppressed = 0;

  if (matching.length > 0) {
    const pendingCount = await NotificationDelivery.countDocuments({
      projectId: event.projectId,
      status: { $in: ["pending", "processing", "retry_scheduled"] }
    });

    for (const integration of matching) {
      const overCap =
        pendingCount + created >= NOTIFICATION_LIMITS.MAX_PENDING_DELIVERIES_PER_PROJECT;

      try {
        await NotificationDelivery.create({
          projectId: event.projectId,
          eventId: event.eventId,
          eventType: event.eventType,
          incidentId: event.incidentId,
          incidentSnapshot: event.incidentSnapshot,
          occurredAt: event.occurredAt,
          integrationId: integration._id,
          integrationName: integration.name,
          integrationVersion: integration.configurationVersion,
          provider: integration.provider,
          status: overCap ? "failed" : "pending",
          maxAttempts: NOTIFICATION_LIMITS.MAX_ATTEMPTS,
          nextAttemptAt: now,
          failedAt: overCap ? now : null,
          terminalAt: overCap ? now : null,
          lastErrorCode: overCap ? "QUEUE_LIMIT_EXCEEDED" : null,
          lastErrorMessage: overCap
            ? "Pending notification queue limit reached for this project"
            : null
        });
        if (overCap) suppressed += 1;
        else created += 1;
      } catch (err) {
        if (err?.code === 11000) {
          duplicates += 1;
        } else {
          throw err;
        }
      }
    }
  }

  await NotificationEvent.updateOne(
    { _id: event._id },
    {
      $set: {
        routingStatus: "routed",
        processedAt: now
      },
      $inc: { routingAttempts: 1 }
    }
  );

  return { matched: matching.length, created, duplicates, suppressed };
}
