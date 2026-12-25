import { RequestEvent } from "../models/RequestEvent.js";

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
      const accepted =
        typeof err?.result?.insertedCount === "number"
          ? err.result.insertedCount
          : Math.max(0, docs.length - duplicates);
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
