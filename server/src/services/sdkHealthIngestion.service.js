import { SDKInstance } from "../models/SDKInstance.js";
import { SDK_HEALTH_LIMITS } from "../config/sdkHealthDefaults.js";
import { AppError } from "../utils/AppError.js";
import { monitoringEvents } from "../realtime/eventDispatcher.js";
import { REALTIME_EVENT_TYPES } from "../realtime/eventTypes.js";

function publishSdkHealthUpdate(projectId, payload) {
  monitoringEvents.publish({
    type: REALTIME_EVENT_TYPES.SDK_HEALTH_UPDATED,
    projectId,
    data: {
      instanceId: payload.instanceId,
      serviceName: payload.serviceName,
      sdkVersion: payload.sdkVersion,
      sequence: payload.sequence,
      isShutdown: Boolean(payload.isShutdown)
    }
  });
}

function buildMutableSnapshotFields(payload, receivedAt) {
  const fields = {
    lastSeenAt: receivedAt,
    lastReportedAt: payload.reportedAt,
    reportIntervalMs: payload.reportIntervalMs,
    lastSequence: payload.sequence,
    counters: payload.counters,
    droppedByReason: payload.droppedByReason,
    queue: payload.queue,
    timestamps: payload.timestamps
  };

  if (payload.isShutdown) {
    fields.shutdownReportedAt = receivedAt;
  }

  return fields;
}

/**
 * Persists the latest cumulative diagnostic snapshot for an SDK instance.
 * Project identity is always derived from the authenticated API key, never the body.
 * Older or duplicate sequence numbers are ignored atomically.
 */
export async function ingestSdkHealthSnapshot(projectId, payload, now = new Date()) {
  const mutableFields = buildMutableSnapshotFields(payload, now);

  const updated = await SDKInstance.findOneAndUpdate(
    {
      projectId,
      instanceId: payload.instanceId,
      lastSequence: { $lt: payload.sequence }
    },
    { $set: mutableFields },
    { new: true }
  ).lean();

  if (updated) {
    publishSdkHealthUpdate(projectId, payload);
    return {
      status: "accepted",
      instanceId: payload.instanceId,
      sequence: payload.sequence
    };
  }

  const existing = await SDKInstance.exists({
    projectId,
    instanceId: payload.instanceId
  });

  if (existing) {
    return {
      status: "ignored_stale",
      instanceId: payload.instanceId,
      sequence: payload.sequence
    };
  }

  const instanceCount = await SDKInstance.countDocuments({ projectId });
  if (instanceCount >= SDK_HEALTH_LIMITS.MAX_INSTANCES_PER_PROJECT) {
    throw new AppError(
      429,
      "SDK_INSTANCE_LIMIT_REACHED",
      `Maximum tracked SDK instances (${SDK_HEALTH_LIMITS.MAX_INSTANCES_PER_PROJECT}) reached for this project`
    );
  }

  try {
    await SDKInstance.create({
      projectId,
      instanceId: payload.instanceId,
      serviceName: payload.serviceName,
      sdkVersion: payload.sdkVersion,
      startedAt: payload.startedAt,
      firstSeenAt: now,
      ...mutableFields
    });
    publishSdkHealthUpdate(projectId, payload);
    return {
      status: "accepted",
      instanceId: payload.instanceId,
      sequence: payload.sequence
    };
  } catch (err) {
    if (err?.code === 11000) {
      // Handle concurrent first-insert races cleanly using the sequence guard.
      const retried = await SDKInstance.findOneAndUpdate(
        {
          projectId,
          instanceId: payload.instanceId,
          lastSequence: { $lt: payload.sequence }
        },
        { $set: mutableFields },
        { new: true }
      ).lean();

      return {
        status: retried ? "accepted" : "ignored_stale",
        instanceId: payload.instanceId,
        sequence: payload.sequence
      };
    }
    throw err;
  }
}
