import { REALTIME_CONFIG } from "../config/realtime.config.js";

/**
 * Strips CR/LF characters to prevent SSE field/newline injection.
 */
export function sanitizeSseField(value) {
  return String(value ?? "").replace(/[\r\n\0]/g, "");
}

export function formatSseComment(text = "heartbeat") {
  return `: ${sanitizeSseField(text)}\n\n`;
}

export function formatSseRetry(retryMs) {
  const safe = Math.max(500, Math.floor(Number(retryMs) || REALTIME_CONFIG.CLIENT_RETRY_MS));
  return `retry: ${safe}\n\n`;
}

export function formatSseEvent({ id, type, data, schemaVersion = 1, projectId, occurredAt }) {
  const safeId = sanitizeSseField(id);
  const safeType = sanitizeSseField(type);
  const envelope = {
    id: safeId,
    type: safeType,
    schemaVersion,
    projectId: projectId ? String(projectId) : null,
    occurredAt: occurredAt || new Date().toISOString(),
    data: data ?? {}
  };

  const json = JSON.stringify(envelope);
  if (Buffer.byteLength(json, "utf8") > REALTIME_CONFIG.MAX_EVENT_BYTES) {
    throw new RangeError(
      `SSE event payload exceeds maximum size (${REALTIME_CONFIG.MAX_EVENT_BYTES} bytes)`
    );
  }

  return `id: ${safeId}\nevent: ${safeType}\ndata: ${json}\n\n`;
}
