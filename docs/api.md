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

### `GET /api/v1/projects/:projectId/traces/:traceId`

Returns `{ traceId, spanCount, totalDurationMs, startedAt, completedAt, spans }`, sorted by `startedAt` with computed `offsetMs` relative to trace start (capped at 500 spans). Returns `404 TRACE_NOT_FOUND` if not found within the project.
