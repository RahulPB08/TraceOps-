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

- **Non-blocking monitoring boundary:** Business requests never wait on or fail because of TraceOps backend outages. All SDK hooks are wrapped in `try/catch`, timers are `.unref()`'d, and network calls use `AbortController` timeouts with capped retries.
- **No plaintext secrets:** Passwords are hashed with `bcrypt`. Ingestion API keys (`to_live_...`) are hashed with SHA-256 and verified via `crypto.timingSafeEqual`; raw keys are returned only once during project creation or key rotation.
- **Data minimization:** Neither the SDK nor the ingestion API stores request bodies, response bodies, cookies, Authorization headers, query parameters, passwords, or raw stack traces.
- **Separation of concerns for auth vs. ingestion:** Dashboard endpoints use JWT Bearer auth (`100kb` JSON limit). `POST /api/v1/ingest` uses project API key auth (`256kb` limit, verified _before_ JSON body parsing) and its own rate limiter.

## Database Collections & Indexes

### `users`

- `name`, `email` (lowercased/trimmed, **unique** index), `passwordHash` (`select: false`), `createdAt`, `updatedAt`.

### `projects`

- `ownerId` (**indexed**), `name`, `description`, `apiKeyHash` (**unique** index, `select: false`), `apiKeyPrefix`, `createdAt`, `updatedAt`.

### `requestevents`

- `eventId`, `projectId`, `serviceName`, `requestId`, `traceId`, `spanId`, `parentSpanId`, `method`, `route`, `statusCode`, `durationMs`, `isError`, `outcome`, `startedAt`, `completedAt`, `receivedAt`.
- Indexes:
  - `{ projectId: 1, eventId: 1 }` (**unique** — idempotent retry deduplication)
  - `{ projectId: 1, startedAt: -1 }`
  - `{ projectId: 1, serviceName: 1, startedAt: -1 }`
  - `{ projectId: 1, method: 1, route: 1, startedAt: -1 }`
  - `{ projectId: 1, traceId: 1 }`
  - `{ receivedAt: 1 }` (**TTL**, `EVENT_RETENTION_DAYS * 86400`, default 7 days)
