# @traceops/sdk

Lightweight Express monitoring middleware with bounded in-memory event buffering, background batch delivery, and zero runtime third-party dependencies.

## Quick Start

```javascript
import express from "express";
import { createTraceOps } from "@traceops/sdk";

const app = express();

const monitor = createTraceOps({
  apiKey: process.env.TRACEOPS_API_KEY,
  serviceName: "order-service",
  endpoint: "http://localhost:4000/api/v1/ingest",
  batchSize: 20,
  flushInterval: 5000
});

app.use(monitor.middleware);
```

On graceful shutdown, call `await monitor.shutdown()` to perform a best-effort final flush.

## Options

| Option             | Default    | Description                                                |
| ------------------ | ---------- | ---------------------------------------------------------- |
| `apiKey`           | _required_ | Project ingestion API key (`to_live_...`)                  |
| `serviceName`      | _required_ | Logical name of the monitored service                      |
| `endpoint`         | _required_ | Full TraceOps ingestion URL                                |
| `batchSize`        | `20`       | Events per batch and immediate flush threshold             |
| `flushInterval`    | `5000`     | Background flush interval (ms)                             |
| `maxQueueSize`     | `1000`     | Hard cap on buffered events in memory                      |
| `requestTimeoutMs` | `3000`     | HTTP timeout for each ingestion attempt                    |
| `maxRetries`       | `2`        | Retries on transient errors (`408`, `429`, `5xx`, network) |
| `baseBackoffMs`    | `200`      | Base exponential backoff delay between retries             |
| `ignorePaths`      | `[]`       | Request paths to exclude from monitoring                   |
| `onError`          | `null`     | Optional callback receiving safe error messages            |

## Reliability & Delivery Policy

- The SDK does **not** guarantee event delivery.
- When the in-memory queue reaches `maxQueueSize`, the **oldest** queued event is dropped (`drop-oldest`).
- Failed batches after `maxRetries` are dropped to avoid retry storms or unbounded memory growth.
- Monitoring failures never block or fail business requests.
- Outgoing ingestion requests include `x-traceops-sdk-internal: 1` to prevent recursive self-monitoring.

## Privacy & Route Normalization

- The SDK **never** reads or transmits request bodies, response bodies, passwords, `Authorization` headers, cookies, session tokens, or query parameters.
- Matched Express routes use templates (e.g., `/api/products/:id`).
- Unmatched `404` requests are normalized to `/unmatched` to avoid unbounded cardinality; other fallback paths strip query strings and replace numeric IDs, UUIDs, and 24-char ObjectIds with `:id`.
