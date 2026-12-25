import { RequestEvent } from "../models/RequestEvent.js";
import { REALTIME_CONFIG } from "../config/realtime.config.js";
import { monitoringEvents } from "../realtime/eventDispatcher.js";
import { REALTIME_EVENT_TYPES } from "../realtime/eventTypes.js";

function publishIngestedTelemetry(projectId, acceptedDocs) {
  if (!acceptedDocs || acceptedDocs.length === 0) return;

  const services = Array.from(new Set(acceptedDocs.map((d) => d.serviceName))).slice(0, 25);
  const traceIds = Array.from(new Set(acceptedDocs.map((d) => d.traceId).filter(Boolean))).slice(
    0,
    REALTIME_CONFIG.MAX_TRACE_IDS_PER_BATCH
  );

  const summaries = acceptedDocs
    .slice(0, REALTIME_CONFIG.MAX_LIVE_SUMMARIES_PER_BATCH)
    .map((d) => ({
      requestId: d.requestId,
      serviceName: d.serviceName,
      method: d.method,
      route: d.route,
      statusCode: d.statusCode,
      durationMs: d.durationMs,
      traceId: d.traceId,
      outcome: d.outcome,
      startedAt: d.startedAt instanceof Date ? d.startedAt.toISOString() : d.startedAt
    }));

  monitoringEvents.publish({
    type: REALTIME_EVENT_TYPES.TELEMETRY_BATCH_INGESTED,
    projectId,
    data: {
      acceptedCount: acceptedDocs.length,
      affectedServices: services,
      summaries,
      sampled: acceptedDocs.length > summaries.length
    }
  });

  monitoringEvents.publish({
    type: REALTIME_EVENT_TYPES.METRICS_INVALIDATED,
    projectId,
    data: { acceptedCount: acceptedDocs.length, affectedServices: services }
  });

  monitoringEvents.publish({
    type: REALTIME_EVENT_TYPES.DEPENDENCIES_INVALIDATED,
    projectId,
    data: { affectedServices: services }
  });

  if (traceIds.length > 0) {
    monitoringEvents.publish({
      type: REALTIME_EVENT_TYPES.TRACES_UPDATED,
      projectId,
      data: { traceIds }
    });
  }
}

export async function ingestEvents(projectId, events) {
  const receivedAt = new Date();

  // Always derive projectId from the authenticated API key, never from event payloads.
  const docs = events.map((event) => ({
    eventId: event.eventId,
    projectId,
    serviceName: event.serviceName,
    requestId: event.requestId,
    traceId: event.traceId,
    spanId: event.spanId,
    parentSpanId: event.parentSpanId ?? null,
    traceFlags: event.traceFlags ?? "01",
    method: event.method,
    route: event.route,
    statusCode: event.statusCode,
    durationMs: event.durationMs,
    isError: event.statusCode >= 500,
    outcome: event.outcome,
    startedAt: event.startedAt,
    completedAt: event.completedAt,
    receivedAt
  }));

  try {
    const inserted = await RequestEvent.insertMany(docs, { ordered: false });
    publishIngestedTelemetry(projectId, inserted);
    return {
      accepted: inserted.length,
      duplicates: 0,
      total: docs.length
    };
  } catch (err) {
    // Handle idempotent retries where some/all events already exist (E11000).
    // Mongoose/MongoDB driver v6 may expose writeErrors as an array or single object.
    const rawWriteErrors = err?.writeErrors;
    const writeErrors = Array.isArray(rawWriteErrors)
      ? rawWriteErrors
      : rawWriteErrors
        ? [rawWriteErrors]
        : [];

    const getWriteErrorCode = (writeErr) => writeErr?.code ?? writeErr?.err?.code;
    const isOnlyDuplicates =
      writeErrors.length > 0 &&
      writeErrors.every((writeErr) => getWriteErrorCode(writeErr) === 11000);

    if (isOnlyDuplicates) {
      const duplicates = writeErrors.length;
      const dupIndices = new Set(writeErrors.map((w) => w?.index ?? w?.err?.index));
      const acceptedDocs = docs.filter((_, idx) => !dupIndices.has(idx));
      const accepted =
        typeof err?.result?.insertedCount === "number"
          ? err.result.insertedCount
          : Math.max(0, docs.length - duplicates);
      if (accepted > 0) {
        publishIngestedTelemetry(projectId, acceptedDocs);
      }
      return {
        accepted,
        duplicates,
        total: docs.length
      };
    }

    if (err?.code === 11000 && writeErrors.length === 0) {
      return {
        accepted: 0,
        duplicates: docs.length,
        total: docs.length
      };
    }

    throw err;
  }
}
