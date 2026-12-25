export const INTERNAL_HEADER_NAME = "x-traceops-sdk-internal";

const DEFAULT_TIMEOUT_MS = 3000;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_BASE_BACKOFF_MS = 200;

function sleep(ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

function isRetryableStatus(status) {
  return status === 408 || status === 429 || status >= 500;
}

async function parseDeliveredCount(response, fallbackLength) {
  try {
    if (typeof response.json !== "function") {
      return fallbackLength;
    }
    const body = await response.json();
    const data = body?.data;
    if (data && typeof data.accepted === "number") {
      const duplicates = typeof data.duplicates === "number" ? data.duplicates : 0;
      return Math.min(fallbackLength, Math.max(0, data.accepted + duplicates));
    }
    return fallbackLength;
  } catch {
    return fallbackLength;
  }
}

export class HttpTransport {
  constructor({
    endpoint,
    apiKey,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxRetries = DEFAULT_MAX_RETRIES,
    baseBackoffMs = DEFAULT_BASE_BACKOFF_MS,
    fetchImpl = globalThis.fetch,
    diagnostics = null,
    onError = null
  }) {
    this.endpoint = endpoint;
    this.apiKey = apiKey;
    this.timeoutMs = timeoutMs;
    this.maxRetries = maxRetries;
    this.baseBackoffMs = baseBackoffMs;
    this.fetchImpl = fetchImpl;
    this.diagnostics = diagnostics;
    this.onError = onError;
  }

  reportError(message) {
    if (typeof this.onError === "function") {
      try {
        this.onError(new Error(message));
      } catch {
        // Never allow user error callbacks to break monitoring or business requests.
      }
    }
  }

  async sendBatch(events) {
    const payload = JSON.stringify({ events });

    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), this.timeoutMs);
      timeoutId.unref?.();

      try {
        if (attempt > 0) {
          this.diagnostics?.recordTransportAttempt({ isRetry: true });
        }

        const response = await this.fetchImpl(this.endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": this.apiKey,
            [INTERNAL_HEADER_NAME]: "1"
          },
          body: payload,
          signal: controller.signal
        });

        clearTimeout(timeoutId);

        if (response.ok) {
          const deliveredCount = await parseDeliveredCount(response, events.length);
          return {
            ok: true,
            status: response.status,
            attempts: attempt + 1,
            deliveredCount
          };
        }

        // Do not retry 4xx configuration/validation failures (except 408/429).
        if (!isRetryableStatus(response.status)) {
          this.reportError(`TraceOps ingestion rejected batch with HTTP ${response.status}`);
          return {
            ok: false,
            retryable: false,
            status: response.status,
            attempts: attempt + 1
          };
        }

        if (attempt === this.maxRetries) {
          this.reportError(`TraceOps ingestion failed after retries with HTTP ${response.status}`);
          return {
            ok: false,
            retryable: true,
            status: response.status,
            attempts: attempt + 1
          };
        }
      } catch (err) {
        clearTimeout(timeoutId);
        const isTimeout = err?.name === "AbortError";
        this.diagnostics?.recordTransportAttempt({
          isTimeout,
          isNetworkError: !isTimeout
        });

        if (attempt === this.maxRetries) {
          const reason = isTimeout ? "request timed out" : "network error";
          this.reportError(`TraceOps ingestion failed (${reason})`);
          return { ok: false, retryable: true, status: 0, attempts: attempt + 1 };
        }
      }

      const delay = this.baseBackoffMs * 2 ** attempt;
      await sleep(delay);
    }

    return { ok: false, retryable: true, status: 0, attempts: this.maxRetries + 1 };
  }
}
