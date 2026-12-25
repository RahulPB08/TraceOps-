import http from "node:http";
import https from "node:https";
import { performance } from "node:perf_hooks";
import { NOTIFICATION_LIMITS } from "../config/notificationDefaults.js";
import { DestinationBlockedError } from "../security/destinationPolicy.js";
import { redactWebhookUrl } from "../security/credentialEncryption.js";

const SLACK_HOST = "hooks.slack.com";
const DISCORD_HOSTS = new Set(["discord.com", "discordapp.com"]);

export function validateProviderWebhookUrl(provider, rawUrl, destinationPolicy, { nodeEnv } = {}) {
  const validated = destinationPolicy.parseAndValidateUrl(rawUrl);

  // Enforce HTTPS for all webhook providers in production.
  if (nodeEnv === "production" && validated.protocol !== "https:") {
    throw new DestinationBlockedError(
      "HTTPS_REQUIRED",
      "Webhook URLs must use HTTPS in production"
    );
  }

  if (provider === "slack" && !validated.isDevAllowed) {
    if (
      validated.protocol !== "https:" ||
      validated.hostname !== SLACK_HOST ||
      !validated.url.pathname.startsWith("/services/")
    ) {
      throw new DestinationBlockedError(
        "INVALID_SLACK_WEBHOOK",
        "Slack webhooks must use https://hooks.slack.com/services/..."
      );
    }
  }

  if (provider === "discord" && !validated.isDevAllowed) {
    if (
      validated.protocol !== "https:" ||
      !DISCORD_HOSTS.has(validated.hostname) ||
      !validated.url.pathname.startsWith("/api/webhooks/")
    ) {
      throw new DestinationBlockedError(
        "INVALID_DISCORD_WEBHOOK",
        "Discord webhooks must use https://discord.com/api/webhooks/..."
      );
    }
  }

  return validated;
}

/**
 * Sends a single bounded webhook POST pinned to a DNS-validated IP address.
 * Never follows redirects, never forwards TraceOps credentials, and redacts URLs from errors.
 */
export async function sendWebhookRequest({
  url,
  body,
  headers = {},
  destinationPolicy,
  provider = "custom_webhook",
  nodeEnv = process.env.NODE_ENV || "development",
  timeoutMs = NOTIFICATION_LIMITS.REQUEST_TIMEOUT_MS
}) {
  const startedAt = new Date();
  const t0 = performance.now();
  const rawBody = typeof body === "string" ? body : JSON.stringify(body);
  const bodyBytes = Buffer.byteLength(rawBody, "utf8");

  if (bodyBytes > NOTIFICATION_LIMITS.MAX_PAYLOAD_BYTES) {
    return {
      startedAt,
      completedAt: new Date(),
      durationMs: Math.round(performance.now() - t0),
      httpStatus: null,
      outcome: "invalid_config",
      errorCode: "PAYLOAD_TOO_LARGE",
      errorMessage: "Notification payload exceeded maximum allowed size",
      retryAfter: null
    };
  }

  let deadlineTimer = null;
  let timedOut = false;
  let req = null;

  const deadlinePromise = new Promise((_, reject) => {
    deadlineTimer = setTimeout(() => {
      timedOut = true;
      const err = new Error("Webhook request timed out");
      err.code = "TIMEOUT";
      req?.destroy(err);
      reject(err);
    }, timeoutMs);
    deadlineTimer.unref?.();
  });

  try {
    validateProviderWebhookUrl(provider, url, destinationPolicy, { nodeEnv });
    const destination = await Promise.race([
      destinationPolicy.resolveAndValidateDestination(url),
      deadlinePromise
    ]);

    const requestFn = destination.protocol === "https:" ? https.request : http.request;
    const path = `${destination.url.pathname || "/"}${destination.url.search || ""}`;

    const response = await Promise.race([
      new Promise((resolve, reject) => {
        const reqOptions = {
          protocol: destination.protocol,
          hostname: destination.address,
          family: destination.family,
          port: destination.port,
          method: "POST",
          path,
          agent: false,
          headers: {
            "Content-Type": "application/json",
            "Content-Length": bodyBytes,
            Host: destination.url.host,
            "User-Agent": "TraceOps-Notifications/1.0",
            Connection: "close",
            ...headers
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
            resolve({
              statusCode: res.statusCode ?? null,
              retryAfter: res.headers["retry-after"] || null
            });
          };
          res.on("data", (chunk) => {
            bytesRead += chunk.length;
            if (bytesRead >= NOTIFICATION_LIMITS.MAX_RESPONSE_BODY_BYTES) {
              finish();
            }
          });
          res.on("end", finish);
          res.on("error", finish);
        });

        req.on("error", reject);
        req.write(rawBody, "utf8");
        req.end();
      }),
      deadlinePromise
    ]);

    const ok = response.statusCode >= 200 && response.statusCode < 300;
    return {
      startedAt,
      completedAt: new Date(),
      durationMs: Math.max(0, Math.round(performance.now() - t0)),
      httpStatus: response.statusCode,
      outcome: ok ? "success" : "http_error",
      errorCode: ok ? null : `HTTP_${response.statusCode}`,
      errorMessage: ok ? null : `Webhook returned HTTP ${response.statusCode}`,
      retryAfter: response.retryAfter
    };
  } catch (err) {
    const completedAt = new Date();
    const durationMs = Math.max(0, Math.round(performance.now() - t0));

    if (timedOut) {
      return {
        startedAt,
        completedAt,
        durationMs,
        httpStatus: null,
        outcome: "timeout",
        errorCode: "TIMEOUT",
        errorMessage: `Webhook delivery timed out after ${timeoutMs}ms`,
        retryAfter: null
      };
    }

    if (err instanceof DestinationBlockedError) {
      return {
        startedAt,
        completedAt,
        durationMs,
        httpStatus: null,
        outcome: "blocked_destination",
        errorCode: err.code || "BLOCKED_DESTINATION",
        errorMessage: redactWebhookUrl(err.message, url).slice(
          0,
          NOTIFICATION_LIMITS.MAX_ERROR_MESSAGE_LENGTH
        ),
        retryAfter: null
      };
    }

    const code = err?.code || "NETWORK_ERROR";
    const outcome =
      code === "ENOTFOUND" || code === "EAI_AGAIN"
        ? "dns_error"
        : code === "ECONNREFUSED" || code === "ECONNRESET"
          ? "connection_error"
          : String(code).startsWith("ERR_TLS_") || String(code).startsWith("CERT_")
            ? "tls_error"
            : "network_error";

    return {
      startedAt,
      completedAt,
      durationMs,
      httpStatus: null,
      outcome,
      errorCode: String(code).slice(0, 64),
      errorMessage: redactWebhookUrl(`Delivery failed (${outcome})`, url),
      retryAfter: null
    };
  } finally {
    if (deadlineTimer) clearTimeout(deadlineTimer);
  }
}
