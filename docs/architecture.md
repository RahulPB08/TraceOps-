# TraceOps Architecture

TraceOps is organized as a **modular monolith** backend with an independently reusable monitoring SDK, a React SPA dashboard, MongoDB Atlas storage, and a standalone Express demonstration app — all inside one npm-workspaces repository.

## Components

1. **TraceOps Frontend (`client/`)** — React 18 + Vite + Tailwind CSS v4 + Recharts SPA. Communicates only through versioned REST APIs (`/api/v1/*`) using Axios and JWT Bearer authentication.
2. **TraceOps Backend (`server/`)** — Express 4 modular monolith separated into `routes → controllers → services → models`, with centralized Zod validation, Pino logging (secret/header redaction), Helmet, CORS, rate limiting, and error handling. `src/app.js` is decoupled from `src/server.js` so integration tests import the Express app directly.
3. **MongoDB (`Atlas` in runtime, `mongodb-memory-server` in tests)** — Stores `User`, `Project`, and `RequestEvent` collections with compound query indexes, unique deduplication index, and configurable TTL expiration.
4. **Monitoring SDK (`sdk/`)** — Zero-runtime-dependency Node.js module (`@traceops/sdk`) exporting Express middleware, bounded in-memory `EventQueue`, native `fetch` `HttpTransport`, and `AsyncLocalStorage` W3C `traceparent` helpers.
5. **Demonstration App (`demo-app/`)** — Standalone Express service integrating `@traceops/sdk` plus a synthetic traffic generator (`src/traffic.js`).

## Data Flow

```text
External Client
      |
      v
Monitored Express Application (demo-app or user app)
      |
      v
@traceops/sdk Middleware
  - Monotonic clock (performance.now)
  - Route template normalization
  - Single-shot finish/close handler (aborted requests supported)
  - Recursion guard (x-traceops-sdk-internal: 1 + endpoint path skip)
  - Zero body / header / cookie / query collection
      |
      v
Bounded In-Memory EventQueue (maxQueueSize: 1000, drop-oldest)
      |  (background batch flush, timeout + limited exponential backoff)
      v
POST /api/v1/ingest
  - API key SHA-256 hash auth (constant-time verify)
  - Dedicated body-size limit (256kb) & rate limiter
  - Zod schema stripping unknown/sensitive keys
  - Project identity derived strictly from API key
  - insertMany(..., { ordered: false }) with E11000 deduplication
      |
      v
MongoDB Atlas (RequestEvent + TTL retention, default 7 days)
      |
      v
JWT-Protected Analytics, Explorer & Trace APIs
  - Ownership checked on every /api/v1/projects/:projectId/* route
  - MongoDB aggregation pipelines
      |
      v
React Dashboard (polling every 15s when Live mode is enabled)
```

## Key Design Decisions

- **Real-time monitoring via Server-Sent Events (Phase 15):** Single-process in-memory event dispatcher (`server/src/realtime/eventDispatcher.js`) emits bounded events strictly **after** MongoDB persistence succeeds (`ingest.service.js`, `notificationEvent.service.js`, `sdkHealthIngestion.service.js`, `uptimeState.service.js`, `notificationDelivery.service.js`). `sseConnectionManager` (`server/src/realtime/connectionManager.js`) enforces project isolation, per-user (`5`), per-project (`25`), and global (`500`) limits, `30`-minute connection lifetimes, shared `20s` heartbeats, and `256 KiB` slow-client backpressure disconnection. Authenticated via `fetch()` streaming with `Authorization: Bearer <token>` (never JWTs in URLs). The frontend shares one connection per project tab via `RealtimeMonitoringProvider`, debounces `metrics.invalidated` refreshes (`2.5s`), and keeps a conservative polling fallback when SSE is not connected.
- **Automated webhook notifications & delivery queue (Phase 13):** Incident lifecycle transitions (`incident.created`, `incident.acknowledged`, `incident.resolved`) emit durable `NotificationEvent` outbox records using deterministic IDs (`inc:<incidentId>:<eventType>`). Failures in notification persistence never break incident detection, acknowledgement, or resolution. A single-process `NotificationWorker` (`server/src/workers/notification.worker.js`) routes pending events into unique `(eventId, integrationId)` `NotificationDelivery` jobs, recovers expired leases, claims jobs atomically, decrypts AES-256-GCM credentials (`TRACEOPS_WEBHOOK_ENCRYPTION_KEY`, required in production), formats provider payloads (Slack Block Kit, Discord embeds with `allowed_mentions: { parse: [] }`, versioned `1.0` custom JSON with optional HMAC-SHA256 signing), and delivers over pinned-IP `webhookTransport.js` reusing Phase 12's SSRF protection. Transient failures (`timeout`, `network_error`, `408`, `429`, `5xx`) retry with bounded exponential backoff + jitter and honor `Retry-After`.
- **Active API uptime monitoring (Phase 12):** A second single-process background scheduler (`server/src/schedulers/uptime.scheduler.js`) executes real bounded HTTP/HTTPS `GET`/`HEAD` probes against user-registered endpoints independent of SDK traffic. `server/src/security/destinationPolicy.js` enforces SSRF defense in depth (scheme/credential/port/ambiguous-IP checks, RFC 1918/loopback/CGNAT/link-local/metadata/IPv4-mapped IPv6 blocking, DNS resolution validation on every attempt, and socket pinning to the approved IP with preserved `Host` header, TLS SNI, and `rejectUnauthorized: true`). Redirects and proxy inheritance are disabled. Development-only exceptions require exact `scheme://host:port` entries in `UPTIME_DEV_ALLOWLIST` (ignored in production; metadata endpoints always blocked). Outages/recoveries reuse Phase 10's `Incident` collection (`sourceType: "uptime_monitor"` with separate partial unique index `{ projectId, monitorId }` where `active: true`). Service Map nodes display a separate `uptime` summary alongside Application Health and SDK Health.
- **SDK health monitoring & delivery diagnostics (Phase 11):** Each `@traceops/sdk` instance generates a random UUID `instanceId` (no IPs/hostnames) and maintains cumulative diagnostic counters satisfying `eventsCollected === eventsDelivered + eventsDropped + queuedEvents + inFlightEvents`. A separate lightweight `HealthReporter` posts cumulative snapshots with monotonic `sequence` numbers to `POST /api/v1/ingest/sdk-health` (`32kb` limit, API key auth, atomic `lastSequence < sequence` guard, `200`-instance cap per project, `30`-day TTL on `SDKInstance.lastSeenAt`). `SDKHealthSnapshot` historical timeseries is intentionally omitted in the MVP. Health statuses (`healthy`, `degraded`, `critical`, `stale`, `stopped`, `unknown`) distinguish graceful shutdown (`isShutdown: true`) from missing reports, surface reliability warning banners on the Dashboard, and attach a separate `sdkHealth` summary to Phase 9 Service Map nodes.
- **Automatic incident detection & lifecycle (Phase 10):** A single-process self-rescheduling background loop (`server/src/schedulers/incident.scheduler.js`) starts only after MongoDB connects (never on test import). It evaluates enabled `AlertRule` documents with bounded concurrency, per-rule failure isolation, deterministic evaluation slots (`lastEvaluationSlot`), and embedded persistent `evaluationState`. Metrics (`server_error_rate`, `avg_latency`, `p95_latency`, `server_error_count`, `request_count`) are computed from `RequestEvent` with hysteresis recovery and conservative `insufficient_data` handling. `Incident` uses a partial unique index `{ projectId: 1, ruleId: 1 }` where `{ active: true }` for database-level deduplication, stores a `ruleConfigurationSnapshot`, and caps `timeline` (`50`) and `relatedTraceIds` (`20`). Active incident counts enrich Phase 9 Service Map nodes.
- **Runtime service dependency mapping (Phase 9):** Instead of static configuration or a separate graph database, TraceOps discovers a directed service dependency graph directly from `RequestEvent` parent-child spans (`projectId`, `traceId`, `spanId`, `parentSpanId`, `serviceName`). Same-service edges and unresolved parents are excluded; boundary-crossing parents are fetched in one bounded batched query (`{ projectId, traceId, spanId }` index). Threshold-based health indicators (`healthy` / `warning` / `critical` / `unknown`) live in `server/src/config/healthThresholds.js`.
- **Multi-service distributed tracing (Phase 8):** Independent Express services propagate W3C `traceparent` (`version-traceId-spanId-flags`) using `AsyncLocalStorage` and explicit `monitor.tracedFetch()` calls (no global fetch patching, optional `allowedTraceOrigins`, API keys stripped). Trace reconstruction (`server/src/services/trace.service.js`) uses a `Map`-based traversal with cycle detection, out-of-order resilience, and non-summed duration (`latestEnd - earliestStart`).
- **Non-blocking monitoring boundary:** Business requests never wait on or fail because of TraceOps backend outages. All SDK hooks are wrapped in `try/catch`, timers are `.unref()`'d, and network calls use `AbortController` timeouts with capped retries.
- **No plaintext secrets:** Passwords are hashed with `bcrypt`. Ingestion API keys (`to_live_...`) are hashed with SHA-256 and verified via `crypto.timingSafeEqual`; raw keys are returned only once during project creation or key rotation.
- **Data minimization:** Neither the SDK nor the ingestion API stores request bodies, response bodies, cookies, Authorization headers, query parameters, passwords, or raw stack traces.
- **Separation of concerns for auth vs. ingestion:** Dashboard endpoints use JWT Bearer auth (`100kb` JSON limit). `POST /api/v1/ingest` uses project API key auth (`256kb` limit, verified _before_ JSON body parsing) and its own rate limiter.

## Database Collections & Indexes

### `users`

- `name`, `email` (lowercased/trimmed, **unique** index), `passwordHash` (`select: false`), `createdAt`, `updatedAt`.

### `projects`

- `ownerId` (**indexed**), `name`, `description`, `apiKeyHash` (**unique** index, `select: false`), `apiKeyPrefix`, `createdAt`, `updatedAt`.

### `notificationintegrations`, `notificationevents` & `notificationdeliveries` (Phase 13)

- `notificationintegrations`: `projectId`, `name`, `description`, `provider`, `encryptedWebhookUrl` (`select: false`), `destinationPreview`, `encryptedSigningSecret` (`select: false`), `hasSigningSecret`, `eventTypes`, `minimumSeverity`, `serviceNames`, `sourceTypes`, `enabled`, `configurationVersion`, delivery health timestamps/counters. Indexes: `{ projectId: 1, enabled: 1 }`, `{ projectId: 1, provider: 1 }`.
- `notificationevents`: durable outbox (`eventId` unique, `eventType`, `schemaVersion`, `incidentId`, immutable `incidentSnapshot`, `occurredAt`, `routingStatus`, `routingAttempts`, `nextRoutingAttemptAt`, `processedAt`). Partial TTL expires **only** `routingStatus: "routed"` events (`NOTIFICATION_RETENTION_DAYS`, default 30 days).
- `notificationdeliveries`: unique `{ eventId: 1, integrationId: 1 }`, `{ status: 1, nextAttemptAt: 1 }`, `{ status: 1, leaseExpiresAt: 1 }`, `{ projectId: 1, createdAt: -1 }`, `{ projectId: 1, incidentId: 1 }`, bounded embedded `attempts` array (max `10`). Partial TTL expires **only** terminal statuses (`delivered`, `failed`, `cancelled`).

### `uptimemonitors` & `uptimechecks` (Phase 12)

- `uptimemonitors`: `projectId`, `name`, `description`, `url`, `method`, `expectedStatusCodes`, `intervalSeconds`, `timeoutMs`, `failureThreshold`, `recoveryThreshold`, `responseTimeThresholdMs`, `serviceName`, `enabled`, `status`, consecutive counters, timestamps, `nextCheckAt`, `lastProcessedSlot`, `configurationVersion`, `createdBy`. Indexes: `{ enabled: 1, nextCheckAt: 1 }`, `{ projectId: 1, status: 1 }`, `{ projectId: 1, serviceName: 1 }`.
- `uptimechecks`: `projectId`, `monitorId`, `configurationVersion`, `scheduledAt`, `startedAt`, `completedAt`, `success`, `eligibleForAvailability`, `isManual`, `statusCode`, `responseTimeMs`, `outcome`, `errorCode`, `errorMessage`, `createdAt`. Indexes: unique partial `{ monitorId: 1, scheduledAt: 1 }` where `{ isManual: false }`, `{ projectId: 1, monitorId: 1, startedAt: -1 }`, TTL `{ createdAt: 1 }` (`UPTIME_CHECK_RETENTION_DAYS * 86400`, default 14 days).

### `sdkinstances` (Phase 11)

- `projectId`, `instanceId`, `serviceName`, `sdkVersion`, `startedAt`, `firstSeenAt`, `lastSeenAt`, `lastReportedAt`, `reportIntervalMs`, `lastSequence`, `counters`, `droppedByReason`, `queue`, `timestamps`, `shutdownReportedAt`.
- Indexes:
  - `{ projectId: 1, instanceId: 1 }` (**unique**)
  - `{ projectId: 1, serviceName: 1, lastSeenAt: -1 }`
  - `{ projectId: 1, lastSeenAt: -1 }`
  - `{ lastSeenAt: 1 }` (**TTL**, `30` days)

### `requestevents`

- `eventId`, `projectId`, `serviceName`, `requestId`, `traceId`, `spanId`, `parentSpanId`, `method`, `route`, `statusCode`, `durationMs`, `isError`, `outcome`, `startedAt`, `completedAt`, `receivedAt`.
- Indexes:
  - `{ projectId: 1, eventId: 1 }` (**unique** — idempotent retry deduplication)
  - `{ projectId: 1, startedAt: -1 }`
  - `{ projectId: 1, serviceName: 1, startedAt: -1 }`
  - `{ projectId: 1, method: 1, route: 1, startedAt: -1 }`
  - `{ projectId: 1, traceId: 1 }`
  - `{ receivedAt: 1 }` (**TTL**, `EVENT_RETENTION_DAYS * 86400`, default 7 days)
