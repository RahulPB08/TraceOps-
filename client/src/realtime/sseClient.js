import { createSseParser } from "./sseParser.js";
import { getReconnectDelayMs, shouldReconnectForStatus } from "./reconnectPolicy.js";

const HEARTBEAT_TIMEOUT_MS = 60000;

/**
 * Authenticated Fetch-streaming SSE client (never puts JWT tokens in URL query parameters).
 */
export function createSseClient({
  url,
  getToken,
  onEvent,
  onStatusChange,
  fetchImpl = globalThis.fetch
}) {
  let controller = null;
  let reconnectTimer = null;
  let inactivityTimer = null;
  let attempt = 0;
  let stopped = false;
  let paused = false;
  let serverRetryMs = null;

  function clearTimers() {
    if (reconnectTimer) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (inactivityTimer) {
      window.clearTimeout(inactivityTimer);
      inactivityTimer = null;
    }
  }

  function resetInactivityWatchdog() {
    if (inactivityTimer) window.clearTimeout(inactivityTimer);
    inactivityTimer = window.setTimeout(() => {
      controller?.abort();
    }, HEARTBEAT_TIMEOUT_MS);
  }

  function scheduleReconnect() {
    if (stopped || paused) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      onStatusChange?.("disconnected");
      return;
    }
    attempt += 1;
    const delay = getReconnectDelayMs(attempt, { serverRetryMs });
    onStatusChange?.("reconnecting");
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = null;
      void connect();
    }, delay);
  }

  async function connect() {
    if (stopped || paused) return;
    const token = getToken?.();
    if (!token) {
      onStatusChange?.("unauthorized");
      return;
    }

    clearTimers();
    controller?.abort();
    controller = new AbortController();

    onStatusChange?.(attempt === 0 ? "connecting" : "reconnecting");

    const parser = createSseParser({
      onRetry: (ms) => {
        serverRetryMs = ms;
      },
      onComment: () => {
        resetInactivityWatchdog();
      },
      onEvent: (evt) => {
        resetInactivityWatchdog();
        onEvent?.(evt);
      }
    });

    try {
      const response = await fetchImpl(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "text/event-stream"
        },
        signal: controller.signal
      });

      if (response.status === 401) {
        onStatusChange?.("unauthorized");
        return;
      }
      if (!shouldReconnectForStatus(response.status)) {
        onStatusChange?.("error");
        return;
      }
      if (!response.ok) {
        scheduleReconnect();
        return;
      }

      const contentType = response.headers.get("content-type") || "";
      if (!contentType.includes("text/event-stream") || !response.body) {
        onStatusChange?.("error");
        return;
      }

      attempt = 0;
      onStatusChange?.("connected");
      resetInactivityWatchdog();

      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8");

      while (!stopped && !paused) {
        const { value, done } = await reader.read();
        if (done) break;
        parser.feed(decoder.decode(value, { stream: true }));
      }

      if (!stopped && !paused) {
        scheduleReconnect();
      }
    } catch (err) {
      if (stopped || paused) return;
      if (err?.name === "AbortError" && !inactivityTimer) {
        return;
      }
      scheduleReconnect();
    } finally {
      if (inactivityTimer) {
        window.clearTimeout(inactivityTimer);
        inactivityTimer = null;
      }
    }
  }

  return {
    start() {
      stopped = false;
      paused = false;
      void connect();
    },
    pause() {
      paused = true;
      clearTimers();
      controller?.abort();
      onStatusChange?.("paused");
    },
    resume() {
      if (!paused) return;
      paused = false;
      attempt = 0;
      void connect();
    },
    reconnect() {
      stopped = false;
      paused = false;
      attempt = 0;
      clearTimers();
      controller?.abort();
      void connect();
    },
    stop() {
      stopped = true;
      clearTimers();
      controller?.abort();
    }
  };
}
