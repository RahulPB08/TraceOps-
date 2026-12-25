import { NotificationIntegration } from "../models/NotificationIntegration.js";
import { NotificationDelivery } from "../models/NotificationDelivery.js";
import { Project } from "../models/Project.js";
import { env } from "../config/env.js";
import { NOTIFICATION_LIMITS } from "../config/notificationDefaults.js";
import { AppError } from "../utils/AppError.js";
import { getTimeRangeBounds, roundMetric } from "../utils/metrics.js";
import { createDestinationPolicy } from "../security/destinationPolicy.js";
import { decryptSecret } from "../security/credentialEncryption.js";
import { formatProviderPayload } from "../notifications/providers/index.js";
import { signWebhookPayload } from "../notifications/webhookSigner.js";
import { sendWebhookRequest } from "../notifications/webhookTransport.js";
import { classifyDeliveryOutcome, computeNextRetryDelayMs } from "../notifications/retryPolicy.js";
import { monitoringEvents } from "../realtime/eventDispatcher.js";
import { REALTIME_EVENT_TYPES } from "../realtime/eventTypes.js";

const combinedDevAllowlist = [env.WEBHOOK_DEV_ALLOWLIST, env.UPTIME_DEV_ALLOWLIST]
  .filter(Boolean)
  .join(",");

export const sharedWebhookDestinationPolicy = createDestinationPolicy({
  nodeEnv: env.NODE_ENV,
  devAllowlist: combinedDevAllowlist
});

export function getPublicAppBaseUrl() {
  const configured = String(env.PUBLIC_APP_URL || "").trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }
  const firstCors = String(env.CORS_ORIGIN || "http://localhost:5173")
    .split(",")[0]
    .trim();
  return firstCors.replace(/\/+$/, "");
}

export function buildIncidentDashboardUrl(projectId, incidentId) {
  return `${getPublicAppBaseUrl()}/projects/${projectId}/incidents/${incidentId}`;
}

export function serializeDelivery(doc, { includeDetails = false } = {}) {
  const base = {
    id: doc._id.toString(),
    projectId: doc.projectId.toString(),
    eventId: doc.eventId,
    eventType: doc.eventType,
    incidentId: doc.incidentId.toString(),
    incidentTitle: doc.incidentSnapshot?.title || "Incident",
    serviceName: doc.incidentSnapshot?.serviceName || null,
    severity: doc.incidentSnapshot?.severity || null,
    integrationId: doc.integrationId.toString(),
    integrationName: doc.integrationName,
    integrationVersion: doc.integrationVersion,
    provider: doc.provider,
    status: doc.status,
    attemptCount: doc.attemptCount,
    manualRetryCount: doc.manualRetryCount || 0,
    maxAttempts: doc.maxAttempts,
    nextAttemptAt: doc.nextAttemptAt,
    firstAttemptAt: doc.firstAttemptAt,
    lastAttemptAt: doc.lastAttemptAt,
    deliveredAt: doc.deliveredAt,
    failedAt: doc.failedAt,
    lastHttpStatus: doc.lastHttpStatus,
    lastErrorCode: doc.lastErrorCode,
    lastErrorMessage: doc.lastErrorMessage,
    occurredAt: doc.occurredAt,
    createdAt: doc.createdAt
  };

  if (includeDetails) {
    base.incidentSnapshot = doc.incidentSnapshot;
    base.attempts = doc.attempts || [];
    base.payloadPreview = doc.payloadPreview || null;
  }

  return base;
}

async function cancelDelivery(deliveryId, code, message, now = new Date()) {
  await NotificationDelivery.updateOne(
    { _id: deliveryId },
    {
      $set: {
        status: "cancelled",
        lastErrorCode: code,
        lastErrorMessage: message,
        leaseOwner: null,
        leaseExpiresAt: null,
        terminalAt: now
      }
    }
  );
}

/**
 * Executes a single atomically-claimed NotificationDelivery job.
 */
export async function processClaimedDelivery(
  delivery,
  {
    destinationPolicy = sharedWebhookDestinationPolicy,
    sendFn = sendWebhookRequest,
    now = new Date()
  } = {}
) {
  const integration = await NotificationIntegration.findById(delivery.integrationId)
    .select("+encryptedWebhookUrl +encryptedSigningSecret")
    .lean();

  if (!integration || !integration.enabled) {
    await cancelDelivery(
      delivery._id,
      "INTEGRATION_DISABLED",
      "Notification integration is disabled or was deleted",
      now
    );
    return { status: "cancelled" };
  }

  if (integration.configurationVersion !== delivery.integrationVersion) {
    await cancelDelivery(
      delivery._id,
      "INTEGRATION_CONFIG_CHANGED",
      "Notification integration destination changed after event was queued",
      now
    );
    return { status: "cancelled" };
  }

  let webhookUrl;
  let signingSecret = null;
  try {
    webhookUrl = decryptSecret(integration.encryptedWebhookUrl);
    if (integration.encryptedSigningSecret) {
      signingSecret = decryptSecret(integration.encryptedSigningSecret);
    }
  } catch {
    await cancelDelivery(
      delivery._id,
      "DECRYPTION_FAILED",
      "Unable to decrypt stored webhook credentials",
      now
    );
    return { status: "cancelled" };
  }

  const project = await Project.findById(delivery.projectId).select("name").lean();
  const incidentUrl = buildIncidentDashboardUrl(
    delivery.projectId.toString(),
    delivery.incidentId.toString()
  );

  const payloadObj = formatProviderPayload(delivery.provider, {
    eventId: delivery.eventId,
    eventType: delivery.eventType,
    occurredAt: delivery.occurredAt,
    projectId: delivery.projectId.toString(),
    projectName: project?.name || "TraceOps",
    incident: delivery.incidentSnapshot,
    incidentUrl
  });

  const rawBody = JSON.stringify(payloadObj);
  const headers = {
    "X-TraceOps-Event": delivery.eventType,
    "X-TraceOps-Delivery-Id": delivery._id.toString()
  };

  if (delivery.provider === "custom_webhook" && signingSecret) {
    const signed = signWebhookPayload(rawBody, signingSecret, Math.floor(now.getTime() / 1000));
    headers["X-TraceOps-Timestamp"] = signed.timestamp;
    headers["X-TraceOps-Signature"] = signed.signature;
  }

  const transportResult = await sendFn({
    url: webhookUrl,
    body: rawBody,
    headers,
    destinationPolicy,
    provider: delivery.provider,
    nodeEnv: env.NODE_ENV
  });

  const attemptNumber = (delivery.attemptCount || 0) + 1;
  const classification = classifyDeliveryOutcome({
    outcome: transportResult.outcome,
    httpStatus: transportResult.httpStatus
  });

  const canRetry = classification.retryable && attemptNumber < delivery.maxAttempts;
  const finalStatus =
    classification.status === "delivered" ? "delivered" : canRetry ? "retry_scheduled" : "failed";

  const attemptEntry = {
    attemptNumber,
    startedAt: transportResult.startedAt,
    completedAt: transportResult.completedAt,
    durationMs: transportResult.durationMs,
    httpStatus: transportResult.httpStatus,
    outcome: transportResult.outcome,
    errorCode: transportResult.errorCode,
    errorMessage: transportResult.errorMessage
  };

  const updateSet = {
    status: finalStatus,
    attemptCount: attemptNumber,
    lastAttemptAt: transportResult.completedAt,
    lastHttpStatus: transportResult.httpStatus,
    lastErrorCode: transportResult.errorCode,
    lastErrorMessage: transportResult.errorMessage,
    leaseOwner: null,
    leaseExpiresAt: null,
    payloadPreview: payloadObj
  };

  if (!delivery.firstAttemptAt) {
    updateSet.firstAttemptAt = transportResult.startedAt;
  }

  if (finalStatus === "delivered") {
    updateSet.deliveredAt = transportResult.completedAt;
    updateSet.terminalAt = transportResult.completedAt;
    await NotificationIntegration.updateOne(
      { _id: integration._id },
      {
        $set: {
          lastSuccessfulDeliveryAt: transportResult.completedAt,
          consecutiveFailures: 0,
          lastErrorMessage: null
        }
      }
    );
  } else if (finalStatus === "retry_scheduled") {
    const delayMs = computeNextRetryDelayMs(attemptNumber, {
      retryAfterHeader: transportResult.retryAfter,
      nowMs: transportResult.completedAt.getTime()
    });
    updateSet.nextAttemptAt = new Date(transportResult.completedAt.getTime() + delayMs);
    await NotificationIntegration.updateOne(
      { _id: integration._id },
      {
        $set: {
          lastFailedDeliveryAt: transportResult.completedAt,
          lastErrorMessage: transportResult.errorMessage
        },
        $inc: { consecutiveFailures: 1 }
      }
    );
  } else {
    updateSet.failedAt = transportResult.completedAt;
    updateSet.terminalAt = transportResult.completedAt;
    await NotificationIntegration.updateOne(
      { _id: integration._id },
      {
        $set: {
          lastFailedDeliveryAt: transportResult.completedAt,
          lastErrorMessage: transportResult.errorMessage
        },
        $inc: { consecutiveFailures: 1 }
      }
    );
  }

  await NotificationDelivery.updateOne(
    { _id: delivery._id },
    {
      $set: updateSet,
      $push: {
        attempts: {
          $each: [attemptEntry],
          $slice: -NOTIFICATION_LIMITS.MAX_ATTEMPT_HISTORY
        }
      }
    }
  );

  monitoringEvents.publish({
    type: REALTIME_EVENT_TYPES.NOTIFICATION_DELIVERY_UPDATED,
    projectId: delivery.projectId,
    data: {
      deliveryId: delivery._id.toString(),
      incidentId: delivery.incidentId.toString(),
      eventType: delivery.eventType,
      provider: delivery.provider,
      status: finalStatus,
      attemptCount: attemptNumber
    }
  });

  return { status: finalStatus, httpStatus: transportResult.httpStatus };
}

export async function getNotificationOverview(projectId, range = "7d") {
  const bounds = getTimeRangeBounds(range);
  const [totalIntegrations, enabledIntegrations, deliveryRows] = await Promise.all([
    NotificationIntegration.countDocuments({ projectId }),
    NotificationIntegration.countDocuments({ projectId, enabled: true }),
    NotificationDelivery.aggregate([
      {
        $match: {
          projectId,
          createdAt: { $gte: bounds.from, $lte: bounds.to }
        }
      },
      {
        $group: {
          _id: "$status",
          count: { $sum: 1 }
        }
      }
    ])
  ]);

  const counts = {
    pending: 0,
    processing: 0,
    retry_scheduled: 0,
    delivered: 0,
    failed: 0,
    cancelled: 0
  };
  for (const row of deliveryRows) {
    if (counts[row._id] !== undefined) counts[row._id] = row.count;
  }

  const finalized = counts.delivered + counts.failed;
  const deliverySuccessRatePercent =
    finalized > 0 ? roundMetric((counts.delivered / finalized) * 100) : null;

  return {
    range: bounds.range,
    from: bounds.from.toISOString(),
    to: bounds.to.toISOString(),
    totalIntegrations,
    enabledIntegrations,
    pendingDeliveries: counts.pending + counts.processing,
    scheduledRetries: counts.retry_scheduled,
    deliveredNotifications: counts.delivered,
    failedNotifications: counts.failed,
    cancelledDeliveries: counts.cancelled,
    deliverySuccessRatePercent
  };
}

export async function listDeliveries(projectId, filters = {}) {
  const bounds = getTimeRangeBounds(filters.range || "7d");
  const match = {
    projectId,
    createdAt: { $gte: bounds.from, $lte: bounds.to }
  };

  if (filters.provider) match.provider = filters.provider;
  if (filters.integrationId) match.integrationId = filters.integrationId;
  if (filters.incidentId) match.incidentId = filters.incidentId;
  if (filters.eventType) match.eventType = filters.eventType;
  if (filters.status) match.status = filters.status;

  const direction = filters.order === "asc" ? 1 : -1;
  const sortField = filters.sortBy || "createdAt";
  const page = filters.page || 1;
  const limit = filters.limit || NOTIFICATION_LIMITS.DEFAULT_PAGE_LIMIT;
  const skip = (page - 1) * limit;

  const [items, totalItems] = await Promise.all([
    NotificationDelivery.find(match)
      .sort({ [sortField]: direction, _id: direction })
      .skip(skip)
      .limit(limit)
      .lean(),
    NotificationDelivery.countDocuments(match)
  ]);

  return {
    range: bounds.range,
    from: bounds.from.toISOString(),
    to: bounds.to.toISOString(),
    items: items.map((d) => serializeDelivery(d)),
    pagination: {
      page,
      limit,
      totalItems,
      totalPages: Math.max(1, Math.ceil(totalItems / limit))
    }
  };
}

export async function getDeliveryById(projectId, deliveryId) {
  const doc = await NotificationDelivery.findOne({ _id: deliveryId, projectId }).lean();
  if (!doc) {
    throw new AppError(404, "DELIVERY_NOT_FOUND", "Notification delivery not found");
  }
  return serializeDelivery(doc, { includeDetails: true });
}

export async function listDeliveriesForIncident(projectId, incidentId) {
  const docs = await NotificationDelivery.find({ projectId, incidentId })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();
  return docs.map((d) => serializeDelivery(d));
}

export async function retryDeliveryManually(projectId, deliveryId) {
  const delivery = await NotificationDelivery.findOne({ _id: deliveryId, projectId });
  if (!delivery) {
    throw new AppError(404, "DELIVERY_NOT_FOUND", "Notification delivery not found");
  }

  if (delivery.status === "delivered") {
    throw new AppError(
      409,
      "ALREADY_DELIVERED",
      "Already delivered notifications cannot be retried"
    );
  }
  if (delivery.status !== "failed") {
    throw new AppError(
      409,
      "RETRY_NOT_ELIGIBLE",
      "Only permanently failed deliveries can be manually retried"
    );
  }
  if ((delivery.manualRetryCount || 0) >= NOTIFICATION_LIMITS.MAX_MANUAL_RETRIES) {
    throw new AppError(
      429,
      "MANUAL_RETRY_LIMIT_REACHED",
      `Maximum manual retries (${NOTIFICATION_LIMITS.MAX_MANUAL_RETRIES}) reached`
    );
  }

  const integration = await NotificationIntegration.findOne({
    _id: delivery.integrationId,
    projectId
  }).lean();
  if (!integration || !integration.enabled) {
    throw new AppError(409, "INTEGRATION_DISABLED", "Integration is disabled or deleted");
  }
  if (integration.configurationVersion !== delivery.integrationVersion) {
    throw new AppError(
      409,
      "INTEGRATION_CONFIG_CHANGED",
      "Integration destination changed after this notification was created"
    );
  }

  delivery.status = "pending";
  delivery.nextAttemptAt = new Date();
  delivery.maxAttempts = Math.max(delivery.maxAttempts, delivery.attemptCount + 1);
  delivery.manualRetryCount = (delivery.manualRetryCount || 0) + 1;
  delivery.terminalAt = null;
  await delivery.save();

  return {
    delivery: serializeDelivery(delivery),
    duplicateWarning:
      "Manual retry may send a duplicate message if the receiver previously accepted it."
  };
}
