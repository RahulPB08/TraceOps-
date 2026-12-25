# @traceops/sdk

Lightweight, zero-runtime-dependency Node.js and Express SDK for **TraceOps** API monitoring, W3C distributed tracing, and SDK delivery diagnostics.

> **Pre-1.0 / Distribution Notice:** `@traceops/sdk` is currently at `0.1.0` (not yet published to the public npm registry). Install from a local tarball built with `npm pack`.

## Requirements

- **Node.js:** `>= 20.0.0` (tested on Node.js 22 LTS)
- **Module Format:** ESM only (`"type": "module"`)
- **Framework:** Express `4.x` / `5.x` compatible middleware signature

## Installation (Local Tarball)

From the TraceOps repository:

```bash
cd sdk
npm pack
```

Then install the generated tarball into your Express application:

```bash
npm install /absolute/path/to/traceops-sdk-0.1.0.tgz
```

## Quick Start

```javascript
import express from "express";
import { createTraceOps } from "@traceops/sdk";

const app = express();

const monitor = createTraceOps({
  endpoint: process.env.TRACEOPS_ENDPOINT || "http://localhost:4000/api/v1/ingest",
  apiKey: process.env.TRACEOPS_API_KEY,
  serviceName: process.env.TRACEOPS_SERVICE_NAME || "order-service",
  ignorePaths: ["/health"]
});

app.use(monitor.middleware);
app.use(express.json());

app.get("/api/orders", (_req, res) => res.json({ orders: [] }));

const server = app.listen(3000);

// Bounded graceful shutdown (SDK never installs signal handlers or calls process.exit)
let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  server.close(async () => {
    await monitor.shutdown();
    process.exit(0);
  });
}

process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
```

See [examples/basic-express](examples/basic-express/server.js) for a runnable standalone example.

## Configuration Options

| Option                | Type                 | Required | Default | Description                                                           |
| --------------------- | -------------------- | -------- | ------- | --------------------------------------------------------------------- |
| `endpoint`            | `string`             | Yes\*    | —       | Full ingestion URL (`https://.../api/v1/ingest` or local HTTP)        |
| `apiKey`              | `string`             | Yes\*    | —       | Project ingestion API key (`to_live_...`)                             |
| `serviceName`         | `string`             | Yes\*    | —       | Logical name of this service                                          |
| `enabled`             | `boolean`            | No       | `true`  | Set `false` for no-op middleware, zero timers, and zero telemetry     |
| `batchSize`           | `number`             | No       | `20`    | Events per batch and immediate flush threshold                        |
| `flushIntervalMs`     | `number`             | No       | `5000`  | Background flush interval in ms (alias: `flushInterval`)              |
| `maxQueueSize`        | `number`             | No       | `1000`  | Hard in-memory queue cap (`drop-oldest` policy when full)             |
| `requestTimeoutMs`    | `number`             | No       | `3000`  | Per-request HTTP timeout in ms                                        |
| `maxRetries`          | `number`             | No       | `2`     | Retries for transient failures (`408`, `429`, `5xx`, network/timeout) |
| `baseBackoffMs`       | `number`             | No       | `200`   | Base exponential backoff delay between retries in ms                  |
| `ignorePaths`         | `(string\|RegExp)[]` | No       | `[]`    | Request paths excluded from monitoring                                |
| `allowedTraceOrigins` | `string[]`           | No       | `[]`    | Optional origin allowlist restricting `traceparent` propagation       |
| `diagnostics`         | `object`             | No       | `{}`    | `{ enabled, reportIntervalMs, requestTimeoutMs, endpoint }`           |
| `onError`             | `function`           | No       | `null`  | Safe error callback (never receives API keys or queued payloads)      |

\* Not required when `enabled: false`.

## Distributed Tracing

The SDK parses and validates incoming W3C `traceparent` headers (`00-<32hex>-<16hex>-<2hex>`), preserves `traceFlags`, and isolates context via Node.js `AsyncLocalStorage`.

Use `monitor.tracedFetch(url, options)` for explicit outgoing HTTP propagation (global `fetch` is **never** monkey-patched, and `x-api-key` headers are stripped):

```javascript
const response = await monitor.tracedFetch("http://inventory-service:5003/api/inventory/check", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ productId: "P101" })
});
```

## SDK Health & Delivery Diagnostics

Each instance generates a random UUID `instanceId` (no IP addresses, hostnames, or hardware IDs) and derives `sdkVersion` directly from `package.json`. Counters satisfy:

```text
eventsCollected === eventsDelivered + eventsDropped + queuedEvents + inFlightEvents
```

- `monitor.getStats()` returns an immutable, zero-network snapshot (never exposes API keys or queued payloads).
- Periodic cumulative snapshots with monotonic `sequence` numbers are sent to `<endpoint>/sdk-health`.
- `await monitor.shutdown()` is idempotent, drains queued events within bounded rounds, records any remaining events under `droppedByReason.shutdownTimeout`, and posts a final `isShutdown: true` snapshot.

## Security & Privacy

- **Never collects** request bodies, response bodies, passwords, `Authorization` headers, cookies, session tokens, or query parameters.
- Matched Express routes use templates (e.g., `/api/users/:id`); unmatched `404` routes normalize to `/unmatched`; fallback paths redact numeric IDs, UUIDs, and 24-char ObjectIds with `:id`.
- Package installation executes **no** `postinstall` scripts and never contacts TraceOps until `createTraceOps()` is called.
- Outgoing ingestion requests include `x-traceops-sdk-internal: 1` to prevent recursive self-monitoring.

## Compatibility

| Contract                | Version                                       |
| ----------------------- | --------------------------------------------- |
| SDK Package             | `0.1.0`                                       |
| Ingestion API           | `/api/v1/ingest`, `/api/v1/ingest/sdk-health` |
| Telemetry Payload       | `v1` (backward-compatible optional fields)    |
| TypeScript Declarations | Included (`types/index.d.ts`)                 |

## Troubleshooting

- **HTTP 401 / 403:** Verify `TRACEOPS_API_KEY` matches an active (non-rotated) project API key.
- **No requests in dashboard:** Confirm `app.use(monitor.middleware)` is registered before routes, check the dashboard time range, and inspect `monitor.getStats()`.
- **Incomplete distributed traces:** Ensure downstream calls use `monitor.tracedFetch()` and share the same TraceOps project API key.
- **App fails to exit:** Call `await monitor.shutdown()` inside your server's `SIGTERM`/`SIGINT` handler.
- **ESM import error:** Ensure your consuming `package.json` includes `"type": "module"` and runs on Node.js `>=20`.

## Limitations

- In-memory queue does **not** guarantee delivery on sudden crashes (`SIGKILL`) or queue overflow (`drop-oldest`).
- CommonJS (`require()`) builds are not included; package is ESM-only.
- Automatic instrumentation for arbitrary HTTP libraries or database drivers is not included.

## License

MIT — see [LICENSE](LICENSE).
