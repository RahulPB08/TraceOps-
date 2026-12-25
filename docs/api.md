# TraceOps REST API Reference

Base URL: `http://localhost:4000` (API routes prefixed with `/api/v1`).

## Response Format

### Success

```json
{
  "success": true,
  "data": {}
}
```

### Error

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request data"
  }
}
```

Validation errors may include a `details` array of `{ field, message }` items. Stack traces and raw database errors are never returned.

---

## Health Check

### `GET /health`

Public endpoint reporting server status, database connection state, uptime, and timestamp.

---

## Authentication

### `POST /api/v1/auth/register`

Creates a user account and returns `{ token, user }`.

- Body: `{ name, email, password }` (`password` min 8 chars).
- Errors: `400 VALIDATION_ERROR`, `409 EMAIL_ALREADY_EXISTS`.

### `POST /api/v1/auth/login`

Authenticates an existing user and returns `{ token, user }`.

- Body: `{ email, password }`.
- Errors: `400 VALIDATION_ERROR`, `401 INVALID_CREDENTIALS`.

### `GET /api/v1/auth/me`

Requires `Authorization: Bearer <token>`. Returns `{ user }`.

---

## Projects (JWT + Ownership Check)

All endpoints below require `Authorization: Bearer <token>`. Accessing a project owned by another user returns `403 FORBIDDEN`. Invalid MongoDB ObjectIds return `400 VALIDATION_ERROR`.

### `POST /api/v1/projects`

Creates a monitoring project. Returns `{ project, apiKey }` (`201`). **The raw `apiKey` is returned only once.**

- Body: `{ name, description? }`.

### `GET /api/v1/projects`

Lists projects owned by the authenticated user. Returns `{ projects }` (never includes `apiKey` or `apiKeyHash`).

### `GET /api/v1/projects/:projectId`

Returns `{ project }`.

### `PATCH /api/v1/projects/:projectId`

Updates `name` and/or `description`. Returns `{ project }`.

### `DELETE /api/v1/projects/:projectId`

Deletes the project and cascade-deletes all associated `RequestEvent` records. Returns `{ deleted: true }`.

### `POST /api/v1/projects/:projectId/rotate-key`

Generates a new ingestion API key, immediately invalidating the old key. Returns `{ project, apiKey }`. **The raw `apiKey` is returned only once.**

---

## Monitoring Ingestion

### `POST /api/v1/ingest`

Requires `x-api-key: <project-api-key>` (separate from JWT auth).

- Body limit: configurable via `INGEST_BODY_LIMIT` (default `256kb`).
- Max batch size: configurable via `INGEST_MAX_BATCH_SIZE` (default `100`).
- Body:
  ```json
  {
    "events": [
      {
        "eventId": "uuid",
        "requestId": "uuid",
        "traceId": "32-hex-chars",
        "spanId": "16-hex-chars",
        "parentSpanId": null,
        "serviceName": "demo-store-api",
        "method": "GET",
        "route": "/api/products/:id",
        "statusCode": 200,
        "durationMs": 14.32,
        "outcome": "completed",
        "startedAt": "2026-12-25T05:00:00.000Z",
        "completedAt": "2026-12-25T05:00:00.014Z"
      }
    ]
  }
  ```
- Unknown fields (such as `projectId`, request bodies, headers, or cookies) are stripped by Zod.
- `projectId` is derived strictly from the authenticated API key, and `isError` is derived strictly from `statusCode >= 500`.
- Success (`202`): `{ accepted, duplicates, total }`.
- Errors: `401 INVALID_API_KEY`, `400 VALIDATION_ERROR`, `413 PAYLOAD_TOO_LARGE`, `429 RATE_LIMIT_EXCEEDED`.

---

## Analytics, Explorer & Traces (JWT + Ownership Check)

Common query parameters:

- `range`: `15m` | `1h` | `24h` (default) | `7d`
- `service`: exact service name
- `method`: `GET` | `POST` | `PUT` | `PATCH` | `DELETE` | `HEAD` | `OPTIONS`
- `status`: status class (`1xx`–`5xx`) or exact 3-digit code (e.g. `404`, `500`)

### `GET /api/v1/projects/:projectId/overview`

Returns `{ range, from, to, metrics, statusDistribution, services }`.

- `metrics`: `totalRequests`, `avgLatencyMs`, `p95LatencyMs`, `successfulRequests` (`2xx`–`3xx`), `clientErrors` (`4xx`), `serverErrors` (`5xx`), `abortedRequests`, `serverErrorRate` (`(5xx / total) * 100`), `activeEndpoints`.

### `GET /api/v1/projects/:projectId/timeseries`

Returns `{ range, from, to, bucketMs, points }`, where each point has `{ timestamp, requestCount, avgLatencyMs, errorCount, clientErrorCount }`. Bucket sizes: `15m → 1m`, `1h → 5m`, `24h → 1h`, `7d → 6h`. Empty buckets are zero-filled.

### `GET /api/v1/projects/:projectId/endpoints`

Query params: `range`, `service`, `method`, `status`, `sortBy` (`totalRequests` | `avgLatencyMs` | `p95LatencyMs` | `serverErrors` | `serverErrorRate` | `lastSeenAt`), `order` (`asc` | `desc`), `limit` (1–100, default 50).
Returns `{ range, from, to, endpoints }`.

### `GET /api/v1/projects/:projectId/errors`

Groups **HTTP 5xx** server failures (excluding 4xx client errors) by `{ serviceName, method, route, statusCode }`.
Query params: `range`, `service`, `method`, `limit` (1–100, default 50).
Returns `{ range, from, to, errors }` with `frequency`, `totalRequests`, `errorRate`, `firstSeenAt`, `lastSeenAt`, and up to 5 `sampleRequestIds`.

### `GET /api/v1/projects/:projectId/requests`

Backend-paginated request explorer.
Query params: `range`, `service`, `method`, `status`, `search` (escaped substring match on `route`), `sortBy` (`startedAt` | `durationMs` | `statusCode`), `order` (`asc` | `desc`), `page` (default 1), `limit` (1–100, default 20).
Returns `{ range, from, to, items, pagination: { page, limit, totalItems, totalPages } }`.

### `GET /api/v1/projects/:projectId/requests/:requestId`

Returns `{ request, spanCount }`. Returns `404 REQUEST_NOT_FOUND` if not found within the project.

### `GET /api/v1/projects/:projectId/traces`

Lists reconstructed trace summaries with backend pagination and filtering.
Query params:

- `range`: `15m` | `1h` | `24h` (default) | `7d`
- `service`: return traces containing at least one span from this service
- `search`: escaped substring match on `traceId`
- `failed`: `true` | `false`
- `minDurationMs`: minimum observed trace duration in milliseconds
- `sortBy`: `startedAt` (default) | `totalDurationMs`
- `order`: `asc` | `desc` (default)
- `page` (default `1`), `limit` (1–100, default `20`)

Returns `{ range, from, to, items, pagination }` with `traceId`, `startedAt`, `completedAt`, `totalDurationMs`, `spanCount`, `serviceCount`, `services`, `failedSpanCount`, `hasError`, `outcome`, `rootService`, `rootMethod`, `rootRoute`, and `rootStatusCode`.

### `GET /api/v1/projects/:projectId/traces/:traceId`

Reconstructs the trace tree using a `Map`-based algorithm supporting out-of-order arrivals, parallel/sequential children, missing parents, multiple roots, and cycle protection.
Returns `{ traceId, spanCount, serviceCount, services, failedSpanCount, abortedSpanCount, totalDurationMs, startedAt, completedAt, outcome, rootSpan, slowestSpan, missingParents, hasCycles, spans }` (each span includes `offsetMs`, `depth`, `childrenCount`, `unresolvedParent`, and `traceFlags`). Capped at 500 spans. Returns `404 TRACE_NOT_FOUND` if not found within the project.

---

## Runtime Service Dependency Mapping (Phase 9 — JWT + Ownership Check)

### `GET /api/v1/projects/:projectId/dependencies`

Automatically extracts the directed service dependency graph from `RequestEvent` parent-child spans (uses `startedAt` window; resolves boundary-crossing parents in a bounded batch query).

Query params:

- `range`: `15m` | `1h` | `24h` (default) | `7d` **or** explicit `from` & `to` ISO timestamps (max 7 days)
- `service`: filter matching services and their immediate neighbors
- `minRequests`: minimum interaction count for edges
- `healthStatus`: `healthy` | `warning` | `critical` | `unknown`

Returns `{ nodes, edges, summary, metadata }` (`metadata` includes `from`, `to`, `generatedAt`, `truncated`, `completeSummary`, `isFiltered`, `thresholds`, `timestampBasis`).

### `GET /api/v1/projects/:projectId/services/:serviceName`

Returns `{ service, incomingDependencies, outgoingDependencies, topEndpoints, recentFailedRequests, relatedTraceIds, metadata }`. Reuses `getEndpointAnalytics` and `listRequests`.

### `GET /api/v1/projects/:projectId/dependencies/details`

Query params: `source` (required), `target` (required), plus `range` or `from`/`to`, `page`, `limit`.
Returns `{ source, target, requestCount, successfulRequests, failedRequests, errorRate, averageLatencyMs, p95LatencyMs, latencyLabel, healthStatus, statusDistribution, recentInteractions, pagination, relatedTraceIds, metadata }`.

---

## Alert Rules & Incident Management (Phase 10 — JWT + Ownership Check)

Project API keys remain restricted to `/api/v1/ingest` and cannot access alert rules or incidents.

### Alert Rules

- `GET /api/v1/projects/:projectId/alert-rules` — Paginated list (`enabled`, `metric`, `severity`, `page`, `limit`).
- `POST /api/v1/projects/:projectId/alert-rules` — Create rule (max `50` per project). Validates scope, metric bounds, and recovery threshold direction.
- `GET /api/v1/projects/:projectId/alert-rules/:ruleId` — Rule configuration + latest persistent `evaluationState`.
- `PATCH /api/v1/projects/:projectId/alert-rules/:ruleId` — Update rule; evaluation-sensitive edits bump `configurationVersion`, reset counters, and close active incidents as `config_change`.
- `PATCH /api/v1/projects/:projectId/alert-rules/:ruleId/status` — Enable/disable rule (`{ enabled: boolean }`). Disabling closes any active incident as `config_change`.
- `DELETE /api/v1/projects/:projectId/alert-rules/:ruleId` — Delete rule while preserving historical incidents (active incident closed as `config_change`).
- `POST /api/v1/projects/:projectId/alert-rules/preview` — Rate-limited dry-run evaluation against recent `RequestEvent` data (never mutates state or creates incidents).

### Incidents

- `GET /api/v1/projects/:projectId/incidents/overview` — Active open/acknowledged/critical counts, resolved count, avg resolution time, severity breakdown, and observed service names.
- `GET /api/v1/projects/:projectId/incidents` — Paginated list (`range`, `status`, `severity`, `service`, `metric`, `search`, `sortBy`, `order`, `page`, `limit`).
- `GET /api/v1/projects/:projectId/incidents/:incidentId` — Full incident details, rule snapshot, bounded lifecycle timeline, related trace IDs, and reconstructed metric history series.
- `POST /api/v1/projects/:projectId/incidents/:incidentId/acknowledge` — Idempotent acknowledgement (returns `409 INVALID_TRANSITION` if already resolved).
- `POST /api/v1/projects/:projectId/incidents/:incidentId/resolve` — Idempotent manual resolution (`{ reason? }`).

---

## SDK Health Monitoring & Delivery Diagnostics (Phase 11)

### Ingestion (`POST /api/v1/ingest/sdk-health` — Project API Key)

Dedicated ingestion endpoint (`32kb` body limit, Zod validation, `x-api-key` auth, rate limited). Derives `projectId` from the authenticated API key and strips unknown fields including any body-supplied `projectId`.

Accepts cumulative snapshots (`instanceId`, `sequence`, `serviceName`, `sdkVersion`, `startedAt`, `reportedAt`, `reportIntervalMs`, `isShutdown`, `counters`, `droppedByReason`, `queue`, `timestamps`). Enforces atomic sequence guards (`lastSequence < sequence`) so duplicate/older reports return `{ status: "ignored_stale" }`, preserves immutable identity fields, and caps instances at `200` per project.

### Dashboard Read APIs (JWT + Ownership Check)

Project API keys are rejected (`401`) on all SDK health read routes. All counters represent **lifetime cumulative totals** per tracked `SDKInstance` (TTL retention: `30` days on `lastSeenAt`).

- `GET /api/v1/projects/:projectId/sdk-health/overview` — Aggregated counts (`healthy`, `degraded`, `critical`, `stale`, `stopped`, `unknown`), `hasReliabilityRisk`, summed lifetime counters, `droppedByReason`, derived percentages (guarded against divide-by-zero), `availableServices`, `availableSdkVersions`, and `thresholds`.
- `GET /api/v1/projects/:projectId/sdk-health/instances` — Paginated, filterable instance list (`service`, `healthStatus`, `sdkVersion`, `search`, `sortBy`, `order`, `page`, `limit`).
- `GET /api/v1/projects/:projectId/sdk-health/instances/:instanceId` — Full instance identity, health classification + reasons, lifetime counters, drop reasons, queue/transport diagnostics, timestamps, and `accountingGap`.

Note: Historical `/sdk-health/timeseries` and `SDKHealthSnapshot` storage are intentionally omitted in the MVP to avoid redundant snapshot storage.

---

## Active API Uptime Monitoring (Phase 12 — JWT + Ownership Check)

Project API keys cannot create, modify, or read uptime monitors. All monitor URLs pass backend SSRF validation (`http`/`https` only, no credentials, ports `80`/`443` in production unless explicitly allowlisted via development-only `UPTIME_DEV_ALLOWLIST`).

- `GET /api/v1/projects/:projectId/uptime/overview` — Monitor status counts, eligible/failed/monitoring-error check counts, weighted `observedAvailabilityPercent` (`null` when 0 eligible checks), `monitoringCoveragePercent`, and `activeAvailabilityIncidents`. Query: `range` (`1h` | `24h` | `7d`) or `from`/`to`.
- `GET /api/v1/projects/:projectId/uptime/monitors` — Paginated monitor list with recent check history strip (`status`, `enabled`, `service`, `search`, `sortBy`, `order`, `page`, `limit`).
- `POST /api/v1/projects/:projectId/uptime/monitors` — Create `GET`/`HEAD` monitor (max `50` per project, `500` global active).
- `GET /api/v1/projects/:projectId/uptime/monitors/:monitorId` — Monitor configuration + availability/coverage/latency summary (`responseTimeBasis: "successful_checks_only"`).
- `PATCH /api/v1/projects/:projectId/uptime/monitors/:monitorId` — Update configuration; evaluation-sensitive edits increment `configurationVersion`, reset counters, and close active incidents as `config_change`.
- `PATCH /api/v1/projects/:projectId/uptime/monitors/:monitorId/status` — Pause/resume (`{ enabled: boolean }`). Pausing closes active incidents as `config_change`.
- `DELETE /api/v1/projects/:projectId/uptime/monitors/:monitorId` — Remove monitor, close active incident as `config_change`, preserve historical incidents (checks expire via TTL).
- `POST /api/v1/projects/:projectId/uptime/monitors/:monitorId/check` — Rate-limited diagnostic-only manual probe (`isManual: true`; never advances scheduled failure/recovery counters or coverage).
- `GET /api/v1/projects/:projectId/uptime/monitors/:monitorId/checks` — Paginated check history (`range`, `from`/`to`, `outcome`, `statusCode`, `includeManual`, `sortBy`, `order`, `page`, `limit`).
- `GET /api/v1/projects/:projectId/uptime/monitors/:monitorId/timeseries` — Bucketed availability and response time series (null gaps preserved for missing checks).
- `GET /api/v1/projects/:projectId/uptime/monitors/:monitorId/outages` — Outage history sourced from `Incident` records (`sourceType: "uptime_monitor"`).

---

## Automated Webhook Notifications (Phase 13 — JWT + Ownership Check)

Project API keys cannot configure or read notification integrations or deliveries. Decrypted webhook URLs and signing secrets are **never** returned by API responses.

### Integrations

- `GET /api/v1/projects/:projectId/notifications/integrations` — List integrations with masked `destinationPreview`, `hasSigningSecret`, filters, and health status (`untested`, `healthy`, `degraded`, `failing`, `disabled`).
- `POST /api/v1/projects/:projectId/notifications/integrations` — Create `slack`, `discord`, or `custom_webhook` integration (max `20`/project; encrypted at rest with AES-256-GCM; strict provider URL validation + SSRF policy).
- `GET /api/v1/projects/:projectId/notifications/integrations/:integrationId` — Safe integration config.
- `PATCH /api/v1/projects/:projectId/notifications/integrations/:integrationId` — Update config or replace credentials (destination/secret changes bump `configurationVersion` and cancel pending deliveries).
- `PATCH /api/v1/projects/:projectId/notifications/integrations/:integrationId/status` — Enable/disable (`{ enabled: boolean }`). Disabling cancels pending/retry-scheduled deliveries.
- `DELETE /api/v1/projects/:projectId/notifications/integrations/:integrationId` — Remove integration, cancel pending deliveries, preserve delivery history.
- `POST /api/v1/projects/:projectId/notifications/integrations/:integrationId/test` — Rate-limited test notification (does not create an incident).

### Delivery History & Manual Retry

- `GET /api/v1/projects/:projectId/notifications/overview` — Integration counts, delivery status counts, and `deliverySuccessRatePercent` (`range`: `1h` | `24h` | `7d`).
- `GET /api/v1/projects/:projectId/notifications/deliveries` — Paginated delivery list (`range`, `provider`, `integrationId`, `incidentId`, `eventType`, `status`, `sortBy`, `order`, `page`, `limit`).
- `GET /api/v1/projects/:projectId/notifications/deliveries/:deliveryId` — Full delivery record, bounded `attempts` timeline, and safe `payloadPreview`.
- `POST /api/v1/projects/:projectId/notifications/deliveries/:deliveryId/retry` — Rate-limited manual retry for eligible `failed` deliveries (max `3` manual retries; rejects `delivered` with `409`).
- `GET /api/v1/projects/:projectId/incidents/:incidentId/notifications` — Deliveries linked to an incident.

---

## Real-Time Event Streaming (Phase 15 — SSE, JWT + Ownership Check)

### `GET /api/v1/projects/:projectId/events/stream`

Opens a long-lived `text/event-stream; charset=utf-8` connection scoped strictly to `:projectId`.
Authenticate using `Authorization: Bearer <token>` (via `fetch()` streaming — **never** pass JWT tokens or API keys in query strings).

Response headers: `Content-Type: text/event-stream; charset=utf-8`, `Cache-Control: no-cache, no-transform`, `X-Accel-Buffering: no`.

Emitted event types (post-persistence only):

- `stream.connected`, `: heartbeat` comments (every `20s`)
- `telemetry.batch_ingested` (max `10` safe request summaries per batch + `affectedServices` + `sampled` flag)
- `metrics.invalidated`, `dependencies.invalidated`, `traces.updated` (bounded `traceIds`)
- `incident.created`, `incident.acknowledged`, `incident.resolved`
- `sdk.health_updated`
- `uptime.check_completed`, `uptime.status_changed`
- `notification.delivery_updated`

Connection limits: `5` per user, `25` per project, `500` total, `30m` lifetime (`429`/`503` when exceeded).

Nginx reverse proxy snippet:

```nginx
location /api/v1/projects/ {
    proxy_pass http://traceops-backend;
    proxy_http_version 1.1;
    proxy_buffering off;
    proxy_read_timeout 90s;
}
```
