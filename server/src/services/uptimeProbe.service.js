import http from "node:http";
import https from "node:https";
import { performance } from "node:perf_hooks";
import {
  UPTIME_LIMITS,
  SYNTHETIC_PROBE_HEADER,
  PROBE_USER_AGENT
} from "../config/uptimeDefaults.js";
import { DestinationBlockedError } from "../security/destinationPolicy.js";

function sanitizeErrorMessage(message) {
  if (!message) return null;
  return String(message).slice(0, UPTIME_LIMITS.MAX_ERROR_MESSAGE_LENGTH);
}

function classifyNetworkError(err) {
  const code = err?.code || err?.name || "NETWORK_ERROR";

  if (err instanceof DestinationBlockedError) {
    return {
      outcome: "blocked_destination",
      errorCode: err.code || "BLOCKED_DESTINATION",
      errorMessage: sanitizeErrorMessage(err.message)
    };
  }

  if (code === "AbortError" || code === "CANCELLED") {
    return {
      outcome: "cancelled",
      errorCode: "CANCELLED",
      errorMessage: "Probe was cancelled"
    };
  }

  if (code === "ETIMEDOUT" || code === "TIMEOUT") {
    return {
      outcome: "timeout",
      errorCode: "TIMEOUT",
      errorMessage: "Request timed out"
    };
  }

  if (code === "ENOTFOUND" || code === "EAI_AGAIN" || code === "EAI_FAIL" || code === "ESERVFAIL") {
    return {
      outcome: "dns_error",
      errorCode: code,
      errorMessage: "DNS resolution failed"
    };
  }

  if (
    typeof code === "string" &&
    (code.startsWith("ERR_TLS_") ||
      code.startsWith("UNABLE_TO_VERIFY_") ||
      code.startsWith("CERT_") ||
      code.startsWith("DEPTH_ZERO_") ||
      code === "ERR_SSL_WRONG_VERSION_NUMBER")
  ) {
    return {
      outcome: "tls_error",
      errorCode: code,
      errorMessage: "TLS certificate or handshake failed"
    };
  }

  if (
    code === "ECONNREFUSED" ||
    code === "ECONNRESET" ||
    code === "EHOSTUNREACH" ||
    code === "ENETUNREACH" ||
    code === "EPIPE"
  ) {
    return {
      outcome: "connection_error",
      errorCode: code,
      errorMessage: "Connection failed"
    };
  }

  return {
    outcome: "network_error",
    errorCode: typeof code === "string" ? code.slice(0, 64) : "NETWORK_ERROR",
    errorMessage: "Network request failed"
  };
}

/**
 * Executes a single bounded HTTP/HTTPS probe pinned to a DNS-validated IP address.
 * - Preserves original Host header and TLS SNI servername with full cert verification.
 * - Disables automatic redirects, proxy inheritance, and unbounded body downloads.
 * - Uses monotonic timing for responseTimeMs and wall-clock dates for history.
 */
export async function executeProbe(
  monitor,
  {
    destinationPolicy,
    scheduledAt = new Date(),
    signal = null,
    httpRequestImpl = null,
    httpsRequestImpl = null
  } = {}
) {
  const startedAt = new Date();
  const monotonicStart = performance.now();
  const timeoutMs = monitor.timeoutMs || UPTIME_LIMITS.TIMEOUT_MS;
  const method = monitor.method === "HEAD" ? "HEAD" : "GET";
  const expectedCodes = Array.isArray(monitor.expectedStatusCodes)
    ? monitor.expectedStatusCodes
    : [200];

  const baseResult = (fields) => {
    const completedAt = new Date();
    const responseTimeMs = Math.max(0, Math.round(performance.now() - monotonicStart));
    return {
      monitorId: monitor._id?.toString?.() || monitor.id || null,
      scheduledAt,
      startedAt,
      completedAt,
      success: false,
      statusCode: null,
      responseTimeMs,
      outcome: "internal_error",
      errorCode: null,
      errorMessage: null,
      ...fields
    };
  };

  if (signal?.aborted) {
    return baseResult({
      outcome: "cancelled",
      errorCode: "CANCELLED",
      errorMessage: "Probe was cancelled before start"
    });
  }

  let destination;
  let deadlineTimer = null;
  let timedOut = false;
  let abortedBySignal = false;
  let req = null;

  const deadlinePromise = new Promise((_, reject) => {
    deadlineTimer = setTimeout(() => {
      timedOut = true;
      const err = new Error("Probe deadline exceeded");
      err.code = "TIMEOUT";
      req?.destroy(err);
      reject(err);
    }, timeoutMs);
    deadlineTimer.unref?.();
  });

  const onExternalAbort = () => {
    abortedBySignal = true;
    const err = new Error("Probe cancelled");
    err.code = "CANCELLED";
    req?.destroy(err);
  };
  signal?.addEventListener("abort", onExternalAbort, { once: true });

  try {
    destination = await Promise.race([
      destinationPolicy.resolveAndValidateDestination(monitor.url),
      deadlinePromise
    ]);

    const requestFn =
      destination.protocol === "https:"
        ? httpsRequestImpl || https.request
        : httpRequestImpl || http.request;

    const path = `${destination.url.pathname || "/"}${destination.url.search || ""}`;
    const hostHeader = destination.url.host;

    const statusCode = await Promise.race([
      new Promise((resolve, reject) => {
        const reqOptions = {
          protocol: destination.protocol,
          // Pin the socket directly to the approved IP to prevent DNS rebinding.
          hostname: destination.address,
          family: destination.family,
          port: destination.port,
          method,
          path,
          agent: false,
          headers: {
            Host: hostHeader,
            "User-Agent": PROBE_USER_AGENT,
            Accept: "*/*",
            Connection: "close",
            [SYNTHETIC_PROBE_HEADER]: "1"
          }
        };

        if (destination.protocol === "https:") {
          reqOptions.servername = destination.hostname;
          reqOptions.rejectUnauthorized = true;
        }

        req = requestFn(reqOptions, (res) => {
          let bytesRead = 0;
          let settled = false;

          const finish = () => {
            if (settled) return;
            settled = true;
            res.destroy();
            resolve(res.statusCode ?? null);
          };

          res.on("data", (chunk) => {
            bytesRead += chunk.length;
            if (bytesRead >= UPTIME_LIMITS.MAX_RESPONSE_BODY_BYTES) {
              finish();
            }
          });
          res.on("end", finish);
          res.on("error", () => finish());

          // Release HEAD or redirect responses immediately without reading body.
          if (method === "HEAD" || (res.statusCode >= 300 && res.statusCode < 400)) {
            finish();
          }
        });

        req.on("error", (err) => reject(err));
        req.end();
      }),
      deadlinePromise
    ]);

    const isExpected = statusCode !== null && expectedCodes.includes(statusCode);
    if (isExpected) {
      return baseResult({
        success: true,
        statusCode,
        outcome: "success"
      });
    }

    return baseResult({
      success: false,
      statusCode,
      outcome: "unexpected_status",
      errorCode: statusCode !== null ? `HTTP_${statusCode}` : "NO_STATUS",
      errorMessage:
        statusCode !== null
          ? `Unexpected HTTP status ${statusCode} (expected ${expectedCodes.join(", ")})`
          : "No HTTP status received"
    });
  } catch (err) {
    if (timedOut) {
      return baseResult({
        outcome: "timeout",
        errorCode: "TIMEOUT",
        errorMessage: `Request timed out after ${timeoutMs}ms`
      });
    }
    if (abortedBySignal || signal?.aborted) {
      return baseResult({
        outcome: "cancelled",
        errorCode: "CANCELLED",
        errorMessage: "Probe was cancelled"
      });
    }
    const classified = classifyNetworkError(err);
    return baseResult(classified);
  } finally {
    if (deadlineTimer) clearTimeout(deadlineTimer);
    signal?.removeEventListener("abort", onExternalAbort);
  }
}
