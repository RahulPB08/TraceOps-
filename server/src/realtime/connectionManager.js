import crypto from "node:crypto";
import { REALTIME_CONFIG } from "../config/realtime.config.js";
import { formatSseComment, formatSseEvent, formatSseRetry } from "./sseSerializer.js";
import { REALTIME_EVENT_TYPES } from "./eventTypes.js";

/**
 * Project-scoped SSE connection manager with per-user, per-project, and global limits,
 * slow-client backpressure protection, shared heartbeat timer, and graceful shutdown.
 */
export function createConnectionManager({
  maxPerUser = REALTIME_CONFIG.MAX_CONNECTIONS_PER_USER,
  maxPerProject = REALTIME_CONFIG.MAX_CONNECTIONS_PER_PROJECT,
  maxTotal = REALTIME_CONFIG.MAX_CONNECTIONS_TOTAL,
  maxLifetimeMs = REALTIME_CONFIG.MAX_CONNECTION_LIFETIME_MS,
  heartbeatIntervalMs = REALTIME_CONFIG.HEARTBEAT_INTERVAL_MS,
  maxPendingBytes = REALTIME_CONFIG.MAX_PENDING_BYTES_PER_CLIENT,
  nowFn = () => Date.now()
} = {}) {
  const byProject = new Map();
  const byUserConns = new Map();
  let totalActive = 0;
  let totalOpened = 0;
  let totalClosed = 0;
  let eventsPublished = 0;
  let eventsDelivered = 0;
  let slowClientsDisconnected = 0;
  let rejectedConnections = 0;
  let heartbeatTimer = null;
  let accepting = true;
  let detachDispatcher = null;

  function ensureHeartbeat() {
    if (heartbeatTimer || heartbeatIntervalMs <= 0) return;
    heartbeatTimer = setInterval(() => {
      const now = nowFn();
      const beat = formatSseComment("heartbeat");
      for (const set of byProject.values()) {
        for (const conn of Array.from(set)) {
          if (now >= conn.expiresAt) {
            removeConnection(conn, { closeStream: true });
            continue;
          }
          safeWrite(conn, beat);
        }
      }
    }, heartbeatIntervalMs);
    heartbeatTimer.unref?.();
  }

  function stopHeartbeatIfIdle() {
    if (totalActive === 0 && heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  }

  function removeConnection(conn, { closeStream = false } = {}) {
    if (conn.closed) return;
    conn.closed = true;

    const projectSet = byProject.get(conn.projectId);
    if (projectSet) {
      projectSet.delete(conn);
      if (projectSet.size === 0) {
        byProject.delete(conn.projectId);
      }
    }

    const userSet = byUserConns.get(conn.userId);
    if (userSet) {
      userSet.delete(conn);
      if (userSet.size === 0) {
        byUserConns.delete(conn.userId);
      }
    }

    totalActive = Math.max(0, totalActive - 1);
    totalClosed += 1;

    if (closeStream) {
      try {
        if (!conn.response.writableEnded) {
          conn.response.end();
        }
      } catch {
        // Ignore errors closing already-broken sockets.
      }
    }

    stopHeartbeatIfIdle();
  }

  function safeWrite(conn, chunk) {
    if (conn.closed || conn.response.writableEnded || conn.response.destroyed) {
      removeConnection(conn);
      return false;
    }

    // Disconnect persistently slow clients rather than buffering unbounded memory.
    if (
      typeof conn.response.writableLength === "number" &&
      conn.response.writableLength > maxPendingBytes
    ) {
      slowClientsDisconnected += 1;
      removeConnection(conn, { closeStream: true });
      return false;
    }

    try {
      conn.response.write(chunk);
      conn.lastWriteAt = nowFn();
      return true;
    } catch {
      removeConnection(conn);
      return false;
    }
  }

  function registerConnection({ projectId, userId, response }) {
    const projectKey = String(projectId);
    const userKey = String(userId);

    if (!accepting) {
      rejectedConnections += 1;
      return { ok: false, reason: "server_shutting_down", status: 503 };
    }
    // If a user reaches their per-user cap (e.g. dev proxy holding stale streams across reloads),
    // evict their oldest stream rather than locking them out with 429.
    const existingUserConns = byUserConns.get(userKey);
    if (existingUserConns && existingUserConns.size >= maxPerUser) {
      const oldest = existingUserConns.values().next().value;
      if (oldest) {
        removeConnection(oldest, { closeStream: true });
      }
    }

    if (totalActive >= maxTotal) {
      rejectedConnections += 1;
      return { ok: false, reason: "max_total_connections", status: 503 };
    }
    const projectSet = byProject.get(projectKey);
    if (projectSet && projectSet.size >= maxPerProject) {
      rejectedConnections += 1;
      return { ok: false, reason: "max_project_connections", status: 429 };
    }

    const now = nowFn();
    const conn = {
      connectionId: crypto.randomUUID(),
      projectId: projectKey,
      userId: userKey,
      response,
      connectedAt: now,
      expiresAt: now + maxLifetimeMs,
      lastWriteAt: now,
      closed: false
    };

    if (!byProject.has(projectKey)) {
      byProject.set(projectKey, new Set());
    }
    byProject.get(projectKey).add(conn);
    if (!byUserConns.has(userKey)) {
      byUserConns.set(userKey, new Set());
    }
    byUserConns.get(userKey).add(conn);
    totalActive += 1;
    totalOpened += 1;

    ensureHeartbeat();

    safeWrite(conn, formatSseRetry(REALTIME_CONFIG.CLIENT_RETRY_MS));
    safeWrite(
      conn,
      formatSseEvent({
        id: conn.connectionId,
        type: REALTIME_EVENT_TYPES.STREAM_CONNECTED,
        projectId: projectKey,
        data: {
          connectionId: conn.connectionId,
          heartbeatIntervalMs: heartbeatIntervalMs,
          expiresAt: new Date(conn.expiresAt).toISOString()
        }
      })
    );

    return {
      ok: true,
      connection: conn,
      cleanup: () => removeConnection(conn)
    };
  }

  function broadcastToProject(event) {
    eventsPublished += 1;
    const projectKey = String(event.projectId);
    const projectSet = byProject.get(projectKey);
    if (!projectSet || projectSet.size === 0) return 0;

    let frame;
    try {
      frame = formatSseEvent(event);
    } catch {
      return 0;
    }

    let delivered = 0;
    for (const conn of Array.from(projectSet)) {
      if (safeWrite(conn, frame)) {
        delivered += 1;
        eventsDelivered += 1;
      }
    }
    return delivered;
  }

  function attachDispatcher(dispatcher) {
    if (detachDispatcher) return;
    detachDispatcher = dispatcher.subscribe((event) => {
      broadcastToProject(event);
    });
  }

  function shutdown() {
    accepting = false;
    if (detachDispatcher) {
      detachDispatcher();
      detachDispatcher = null;
    }
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    for (const set of Array.from(byProject.values())) {
      for (const conn of Array.from(set)) {
        removeConnection(conn, { closeStream: true });
      }
    }
  }

  function reopen() {
    accepting = true;
  }

  function getDiagnostics() {
    return {
      activeConnections: totalActive,
      totalConnectionsOpened: totalOpened,
      totalConnectionsClosed: totalClosed,
      eventsPublished,
      eventsDelivered,
      slowClientsDisconnected,
      rejectedConnections
    };
  }

  return {
    registerConnection,
    broadcastToProject,
    attachDispatcher,
    shutdown,
    reopen,
    getDiagnostics
  };
}

export const sseConnectionManager = createConnectionManager();
