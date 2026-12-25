# Testing Guide & Actual Results

TraceOps uses **Vitest** across all three testable workspaces (`server`, `sdk`, `client`), **Supertest** + **mongodb-memory-server** for backend API integration tests, real `node:http` servers for SDK reliability tests, and **React Testing Library** for frontend workflows.

Running tests does **not** require a live MongoDB Atlas connection.

## Commands

```bash
# Run all workspace tests
npm test

# Run individual workspace suites
npm run test:server
npm run test:sdk
npm run test:client

# Lint, format check, and production client build
npm run lint
npm run format:check
npm run build:client
```

## Coverage by Suite

### Server (`server/tests/` — 10 files, 44 tests)

- **Unit:** `env.test.js`, `apiKey.test.js`, `validators.test.js`, `metrics.test.js`
  - Env validation & short `JWT_SECRET` rejection, cryptographic API key generation/SHA-256 hashing/constant-time verification, Zod normalization & operator rejection, percentile/bucket/regex-escape helpers.
- **Integration:** `health.test.js`, `auth.test.js`, `projects.test.js`, `ingest.test.js`, `analytics.test.js`, `security.test.js`
  - `/health` & Helmet headers, registration/duplicate `409`/hashing/login/JWT expiry, project CRUD/key rotation/strict cross-user `403` isolation, ingestion auth/validation/field-stripping/idempotent deduplication/per-project `eventId` scope, overview/P95/timeseries/endpoints/errors/pagination/safe regex/trace `offsetMs`, malformed JSON `400`, payload limit `413`, batch limit `400`, NoSQL operator rejection, unauthenticated `401` on all analytics routes, and cascade deletion.

### SDK (`sdk/tests/` — 4 files, 23 tests)

- `collector.test.js` — batch trigger, `maxQueueSize` `drop-oldest` policy, overlapping flush prevention, failed batch drops, graceful `shutdown()` drain.
- `transport.test.js` — `x-api-key` and `x-traceops-sdk-internal: 1` headers, exponential backoff retries on `5xx`, no retry on `401`, network failure isolation, zero API key leakage.
- `middleware.test.js` — route template normalization, `/unmatched` 404 fallback, ID redaction, W3C `traceparent` parsing/propagation, privacy exclusions, 4xx vs 5xx `isError`, aborted requests, duplicate `finish`/`close` suppression, recursion guard, `enqueue` throw isolation.
- `reliability.test.js` — real HTTP servers verifying live batch delivery, slow request timing, `500` error capture, unreachable backend resilience + bounded drops, client disconnect abort handling, and `AbortController` timeout enforcement.

### Client (`client/tests/` — 5 files, 8 tests)

- `App.test.jsx` — unauthenticated redirect to `/login`.
- `LoginPage.test.jsx` — login submission, JWT persistence, safe API error banner.
- `ProjectsPage.test.jsx` — empty state, project creation modal, one-time raw API key reveal modal.
- `DashboardPage.test.jsx` — live metrics rendering, empty state, error state with working retry button.
- `RequestsPage.test.jsx` — request table rendering and backend query filtering (`method`, `status`).

## Latest Recorded Results (Phase 16 Run)

- `npm run test:server`: **28/28 files, 102/102 tests passed** (adds `/health/live` and `/health/ready` checks in `health.test.js`).
- `npm run test:sdk`: **7/7 files, 39/39 tests passed**.
- `npm run test:demo`: **1/1 file, 4/4 tests passed**.
- `npm run test:client`: **20/20 files, 38/38 tests passed**.
- **Total:** **183/183 tests passing across 56 test files.**
- `npm run lint`: **Passed** (0 errors; 3 `no-console` warnings in standalone example scripts).
- `npm run format:check`: **Passed**.
- `npm run build`: **Passed** (0 warnings).
- `bash -n scripts/setup-docker.sh && bash -n scripts/smoke-test.sh`: **Passed**.
- **Docker execution blocker:** Docker Engine is not installed in this environment (`docker: command not found`), so `docker compose build`, `docker compose up`, image sizing/scanning, and container runtime stats were not executed locally. Full Compose validation and smoke testing are wired into `.github/workflows/ci.yml` (`docker-compose-smoke`).
