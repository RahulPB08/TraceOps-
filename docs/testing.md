# Testing Guide & Actual Results

TraceOps uses **Vitest** across all four testable workspaces (`server`, `sdk`, `client`, `demo-app`), **Supertest** + **mongodb-memory-server** for backend API integration tests, real `node:http` servers for SDK and demo-app reliability tests, and **React Testing Library** for frontend workflows.

Running tests does **not** require a live MongoDB Atlas connection. However, on the **first run** in a fresh environment, `mongodb-memory-server` downloads a MongoDB server binary from `fastdl.mongodb.org` (cached locally afterward). If that host is blocked by a firewall/proxy, the 12 database-backed integration test files cannot start their in-memory MongoDB instance.

No coverage provider package (`@vitest/coverage-v8`) is currently installed in `devDependencies`.

## Commands

```bash
# Run all workspace tests
npm test

# Run individual workspace suites
npm run test:server
npm run test:sdk
npm run test:demo
npm run test:client

# Lint, format check, and production client build
npm run lint
npm run format:check
npm run build
```

## Coverage by Suite

### Server (`server/tests/` — 31 files, 139 tests)

- **Unit (16 files, 84 tests):** `env.test.js`, `apiKey.test.js`, `validators.test.js`, `metrics.test.js`, `trace.test.js`, `dependencyGraph.test.js`, `thresholdEvaluation.test.js`, `incidentScheduler.test.js`, `diagnosticMetrics.test.js`, `destinationPolicy.test.js`, `uptimeProbe.test.js`, `uptimeScheduler.test.js`, `uptimeState.test.js`, `notificationCore.test.js`, `realtimeCore.test.js`, `auditRegression.test.js` (26 tests covering BUG-002, BUG-003, BUG-004, BUG-005, BUG-007, and BUG-012).
- **Integration (15 files, 54 tests):**
  - `health.test.js` (8 tests, no DB required): `/health` `200`/`503`, `/health/live`, `/health/ready`, Helmet headers, `404` envelope, fast-fail `503 DATABASE_UNAVAILABLE` middleware & error handler, and rate-limiter isolation.
  - Database-backed (`mongodb-memory-server`, 14 files, 46 tests): `auth.test.js`, `projects.test.js`, `ingest.test.js`, `analytics.test.js` (includes BUG-001 `eventId` detail resolution), `analyticsAccuracy.test.js` (20-event hand-calculated dataset), `isolation.test.js` (all 54 project-scoped routes cross-user `403` check + M-09 cross-resource `404` check), `traces.test.js`, `dependencies.test.js`, `alerts.test.js` (includes BUG-006 hysteresis band), `sdkHealth.test.js`, `uptime.test.js`, `notifications.test.js`, `realtime.test.js`, `security.test.js` (includes BUG-010 delete ordering).

### SDK (`sdk/tests/` — 7 files, 43 tests)

- `collector.test.js` — batch trigger, `maxQueueSize` `drop-oldest` policy, overlapping flush prevention, burst-tail follow-up drain, failed batch drops, and graceful `shutdown()` drain (including 300 queued events).
- `transport.test.js` — `x-api-key` and `x-traceops-sdk-internal: 1` headers, exponential backoff retries on `5xx`, no retry on `401`, network failure isolation, zero API key leakage.
- `middleware.test.js` — route template normalization, `/unmatched` 404 fallback, ID redaction, W3C `traceparent` parsing/propagation, privacy exclusions, 4xx vs 5xx `isError`, aborted requests (`statusCode: 0` when headers unsent), duplicate `finish`/`close` suppression, double-instrumentation guard, `RegExp` `ignorePaths`, recursion guard, and `enqueue` throw isolation.
- `diagnostics.test.js` — instance identity, event accounting invariant, partial batch ack, drop reasons, health reporter retries/throttling, immutable snapshots.
- `tracedFetch.test.js` — outgoing W3C `traceparent` propagation, `allowedTraceOrigins`, `AsyncLocalStorage` isolation.
- `packaging.test.js` — `SDK_VERSION` derivation, `enabled: false` no-op mode, multi-instance isolation, strict option validation (`batchSize`, `maxQueueSize`, `requestTimeoutMs`, `maxRetries`, `flushInterval`, `ignorePaths`).
- `reliability.test.js` — real HTTP servers verifying live batch delivery, slow request timing, `500` error capture, unreachable backend resilience + bounded drops, client disconnect abort handling, and `AbortController` timeout enforcement.

### Demo App (`demo-app/tests/` — 1 file, 4 tests)

- End-to-end 4-service distributed tracing (`api-gateway` → `order-service` → `inventory-service` / `payment-service`) over real HTTP.

### Client (`client/tests/` — 22 files, 42 tests)

- Core auth & navigation: `App.test.jsx`, `AuthContext.test.jsx` (`503`/network session preservation vs `401` logout), `LoginPage.test.jsx`, `ProjectsPage.test.jsx`.
- Observability views: `DashboardPage.test.jsx` (with mocked `sdkHealth.api.js`), `RequestsPage.test.jsx`, `RequestsPageNavigation.test.jsx` (BUG-001 `eventId` row click), `TracesPage.test.jsx`, `TraceDetailPage.test.jsx`, `ServiceMapPage.test.jsx`, `AlertRulesPage.test.jsx`, `IncidentsPage.test.jsx`, `IncidentDetailPage.test.jsx`, `SdkHealthPage.test.jsx`, `SdkInstanceDetailPage.test.jsx`, `UptimePage.test.jsx`, `UptimeDetailPage.test.jsx`, `NotificationsPage.test.jsx`, `NotificationDeliveryDetailPage.test.jsx`.
- Helpers & realtime: `graphLayout.test.js`, `traceUtils.test.js`, `realtime.test.jsx`.

## Latest Recorded Results

- `npm run test:server`: **31/31 files, 139/139 tests passed** (includes BUG-007 `request_count` validation, UI-2 SSE oldest-stream eviction test, `auditRegression.test.js`, BUG-001/006/010 integration checks, `isolation.test.js` with M-09 cross-resource isolation, and `analyticsAccuracy.test.js`).
- `npm run test:sdk`: **7/7 files, 43/43 tests passed**.
- `npm run test:demo`: **1/1 file, 4/4 tests passed**.
- `npm run test:client`: **22/22 files, 42/42 tests passed** (includes `RequestsPageNavigation.test.jsx` for BUG-001 and `Refresh incidents` label check).
- **Total:** **228/228 tests passed across 61 test files.**
- `npm run lint`: **Passed** (0 errors; 3 pre-existing `no-console` warnings in standalone example/receiver scripts).
- `npm run format:check`: **Passed**.
- `npm run build`: **Passed** (0 warnings).

- **Docker execution blocker:** Docker Engine is not installed in this environment (`docker: command not found`), so `docker compose build`, `docker compose up`, image sizing/scanning, and container runtime stats were not executed locally. Full Compose validation and smoke testing are wired into `.github/workflows/ci.yml` (`docker-compose-smoke`).
