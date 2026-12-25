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

## Latest Recorded Results (Phase 6 Run)

- `npm test`: **75/75 passed across 19 test files** (`server`: 44/44 in 4.49s, `sdk`: 23/23, `client`: 8/8).
- `npm run lint`: **Passed** (0 errors, 0 warnings).
- `npm run format:check`: **Passed**.
- `npm run build:client`: **Passed** in 3.09s with 0 warnings (`manualChunks`: `index` 65.61 kB, `ui` 77.50 kB, `react` 165.01 kB, `charts` 418.25 kB).
- Live Atlas connection check from the build sandbox was blocked by Atlas IP whitelist (expected until your local/deployment IP is added in Atlas **Network Access**).
