import { NotificationIntegration } from "../models/NotificationIntegration.js";
import { NotificationDelivery } from "../models/NotificationDelivery.js";
import { Project } from "../models/Project.js";
import { env } from "../config/env.js";
import { NOTIFICATION_LIMITS } from "../config/notificationDefaults.js";
import { AppError } from "../utils/AppError.js";
import { DestinationBlockedError } from "../security/destinationPolicy.js";
import { encryptSecret, decryptSecret, maskWebhookUrl } from "../security/credentialEncryption.js";
import {
  validateProviderWebhookUrl,
  sendWebhookRequest
} from "../notifications/webhookTransport.js";
import { formatProviderTestPayload } from "../notifications/providers/index.js";
import { signWebhookPayload } from "../notifications/webhookSigner.js";
import { sharedWebhookDestinationPolicy } from "./notificationDelivery.service.js";

export function classifyIntegrationHealth(integration) {
  if (!integration.enabled) return "disabled";
  if (!integration.lastSuccessfulDeliveryAt && !integration.lastFailedDeliveryAt) {
    return "untested";
  }
  if ((integration.consecutiveFailures || 0) >= 3) return "failing";
  if ((integration.consecutiveFailures || 0) >= 1) return "degraded";
  return "healthy";
}

export function serializeIntegration(doc) {
  return {
    id: doc._id.toString(),
    projectId: doc.projectId.toString(),
    name: doc.name,
    description: doc.description || "",
    provider: doc.provider,
    destinationPreview: doc.destinationPreview,
    hasSigningSecret: Boolean(doc.hasSigningSecret),
    eventTypes: doc.eventTypes,
    minimumSeverity: doc.minimumSeverity,
    serviceNames: doc.serviceNames || [],
    sourceTypes: doc.sourceTypes || [],
    enabled: doc.enabled,
    configurationVersion: doc.configurationVersion,
    healthStatus: classifyIntegrationHealth(doc),
    lastSuccessfulDeliveryAt: doc.lastSuccessfulDeliveryAt,
    lastFailedDeliveryAt: doc.lastFailedDeliveryAt,
    lastErrorMessage: doc.lastErrorMessage,
    consecutiveFailures: doc.consecutiveFailures || 0,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt
  };
}

function assertValidWebhookUrl(provider, rawUrl, policy = sharedWebhookDestinationPolicy) {
  try {
    validateProviderWebhookUrl(provider, rawUrl, policy, { nodeEnv: env.NODE_ENV });
  } catch (err) {
    if (err instanceof DestinationBlockedError) {
      throw new AppError(400, err.code || "BLOCKED_DESTINATION", err.message);
    }
    throw err;
  }
}

async function cancelPendingDeliveriesForIntegration(integrationId, code, message) {
  await NotificationDelivery.updateMany(
    {
      integrationId,
      status: { $in: ["pending", "retry_scheduled"] }
    },
    {
      $set: {
        status: "cancelled",
        lastErrorCode: code,
        lastErrorMessage: message,
        terminalAt: new Date()
      }
    }
  );
}

export async function createIntegration(
  projectId,
  userId,
  input,
  policy = sharedWebhookDestinationPolicy
) {
  assertValidWebhookUrl(input.provider, input.webhookUrl, policy);

  const count = await NotificationIntegration.countDocuments({ projectId });
  if (count >= NOTIFICATION_LIMITS.MAX_INTEGRATIONS_PER_PROJECT) {
    throw new AppError(
      429,
      "INTEGRATION_LIMIT_REACHED",
      `Maximum ${NOTIFICATION_LIMITS.MAX_INTEGRATIONS_PER_PROJECT} notification integrations allowed per project`
    );
  }

  const encryptedWebhookUrl = encryptSecret(input.webhookUrl);
  const hasSecret = input.provider === "custom_webhook" && Boolean(input.signingSecret);
  const encryptedSigningSecret = hasSecret ? encryptSecret(input.signingSecret) : null;

  const doc = await NotificationIntegration.create({
    projectId,
    createdBy: userId,
    name: input.name,
    description: input.description || "",
    provider: input.provider,
    encryptedWebhookUrl,
    destinationPreview: maskWebhookUrl(input.webhookUrl),
    encryptedSigningSecret,
    hasSigningSecret: hasSecret,
    eventTypes: input.eventTypes,
    minimumSeverity: input.minimumSeverity,
    serviceNames: input.serviceNames || [],
    sourceTypes: input.sourceTypes,
    enabled: input.enabled
  });

  return serializeIntegration(doc);
}

export async function listIntegrations(projectId) {
  const docs = await NotificationIntegration.find({ projectId }).sort({ createdAt: -1 }).lean();
  return docs.map(serializeIntegration);
}

export async function getIntegrationById(projectId, integrationId) {
  const doc = await NotificationIntegration.findOne({ _id: integrationId, projectId }).lean();
  if (!doc) {
    throw new AppError(404, "INTEGRATION_NOT_FOUND", "Notification integration not found");
  }
  return serializeIntegration(doc);
}

export async function updateIntegration(
  projectId,
  integrationId,
  updates,
  policy = sharedWebhookDestinationPolicy
) {
  const doc = await NotificationIntegration.findOne({ _id: integrationId, projectId }).select(
    "+encryptedWebhookUrl +encryptedSigningSecret"
  );
  if (!doc) {
    throw new AppError(404, "INTEGRATION_NOT_FOUND", "Notification integration not found");
  }

  let destinationChanged = false;

  if (updates.webhookUrl) {
    assertValidWebhookUrl(doc.provider, updates.webhookUrl, policy);
    doc.encryptedWebhookUrl = encryptSecret(updates.webhookUrl);
    doc.destinationPreview = maskWebhookUrl(updates.webhookUrl);
    destinationChanged = true;
  }

  if (doc.provider === "custom_webhook" && updates.signingSecret !== undefined) {
    if (updates.signingSecret) {
      doc.encryptedSigningSecret = encryptSecret(updates.signingSecret);
      doc.hasSigningSecret = true;
    } else {
      doc.encryptedSigningSecret = null;
      doc.hasSigningSecret = false;
    }
    destinationChanged = true;
  }

  for (const field of [
    "name",
    "description",
    "eventTypes",
    "minimumSeverity",
    "serviceNames",
    "sourceTypes"
  ]) {
    if (updates[field] !== undefined) {
      doc[field] = updates[field];
    }
  }

  if (destinationChanged) {
    doc.configurationVersion += 1;
    await cancelPendingDeliveriesForIntegration(
      doc._id,
      "INTEGRATION_CONFIG_CHANGED",
      "Pending delivery cancelled because integration destination changed"
    );
  }

  await doc.save();
  return serializeIntegration(doc);
}

export async function setIntegrationStatus(projectId, integrationId, enabled) {
  const doc = await NotificationIntegration.findOne({ _id: integrationId, projectId });
  if (!doc) {
    throw new AppError(404, "INTEGRATION_NOT_FOUND", "Notification integration not found");
  }

  doc.enabled = enabled;
  if (!enabled) {
    await cancelPendingDeliveriesForIntegration(
      doc._id,
      "INTEGRATION_DISABLED",
      "Pending delivery cancelled because integration was disabled"
    );
  }

  await doc.save();
  return serializeIntegration(doc);
}

export async function deleteIntegration(projectId, integrationId) {
  const doc = await NotificationIntegration.findOne({ _id: integrationId, projectId });
  if (!doc) {
    throw new AppError(404, "INTEGRATION_NOT_FOUND", "Notification integration not found");
  }

  await cancelPendingDeliveriesForIntegration(
    doc._id,
    "INTEGRATION_DELETED",
    "Pending delivery cancelled because integration was deleted"
  );
  await doc.deleteOne();
}

export async function sendTestNotification(
  projectId,
  integrationId,
  policy = sharedWebhookDestinationPolicy
) {
  const doc = await NotificationIntegration.findOne({ _id: integrationId, projectId }).select(
    "+encryptedWebhookUrl +encryptedSigningSecret"
  );
  if (!doc) {
    throw new AppError(404, "INTEGRATION_NOT_FOUND", "Notification integration not found");
  }

  const webhookUrl = decryptSecret(doc.encryptedWebhookUrl);
  const signingSecret = doc.encryptedSigningSecret
    ? decryptSecret(doc.encryptedSigningSecret)
    : null;
  const project = await Project.findById(projectId).select("name").lean();

  const payload = formatProviderTestPayload(doc.provider, {
    projectId: projectId.toString(),
    projectName: project?.name || "TraceOps"
  });
  const rawBody = JSON.stringify(payload);
  const headers = {
    "X-TraceOps-Event": "integration.test",
    "X-TraceOps-Delivery-Id": `test-${Date.now()}`
  };

  if (doc.provider === "custom_webhook" && signingSecret) {
    const signed = signWebhookPayload(rawBody, signingSecret);
    headers["X-TraceOps-Timestamp"] = signed.timestamp;
    headers["X-TraceOps-Signature"] = signed.signature;
  }

  const result = await sendWebhookRequest({
    url: webhookUrl,
    body: rawBody,
    headers,
    destinationPolicy: policy,
    provider: doc.provider,
    nodeEnv: env.NODE_ENV
  });

  if (result.outcome === "success") {
    doc.lastSuccessfulDeliveryAt = result.completedAt;
    doc.consecutiveFailures = 0;
    doc.lastErrorMessage = null;
  } else {
    doc.lastFailedDeliveryAt = result.completedAt;
    doc.consecutiveFailures = (doc.consecutiveFailures || 0) + 1;
    doc.lastErrorMessage = result.errorMessage;
  }
  await doc.save();

  return {
    success: result.outcome === "success",
    httpStatus: result.httpStatus,
    durationMs: result.durationMs,
    outcome: result.outcome,
    errorCode: result.errorCode,
    errorMessage: result.errorMessage
  };
}
