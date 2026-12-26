# TraceOps

**Lightweight API monitoring and request tracing platform built with the MERN stack.**

Developed as a technical assessment project for the Software Developer Intern role at **Frigga Cloud Labs**.

---

## Problem Statement

Developers often struggle to spot slow API endpoints, frequent HTTP 5xx server failures, and request-level bottlenecks by manually digging through server logs across services. TraceOps centralizes monitoring by letting developers register projects, drop in a lightweight Express middleware with minimal configuration, ingest telemetry safely without affecting business requests, and analyze performance through a focused React dashboard.

---

## Features & Functionality

- **Authentication & Isolation:** User registration, login, bcrypt password hashing, JWT authentication, and strict per-user project ownership checks on every protected endpoint.
- **Project & API Key Management:** Create, update, and delete projects (with confirmation and cascade event cleanup). Generate and rotate cryptographically secure ingestion API keys (`to_live_...`). Only SHA-256 hashes are stored in MongoDB; raw keys are revealed once.
- **Reusable Monitoring SDK (`@traceops/sdk`):** Zero-runtime-dependency Express middleware using a monotonic clock (`performance.now()`), route template normalization, single-shot `finish`/`close` lifecycle tracking (handles aborted requests), W3C `traceparent` parsing + `AsyncLocalStorage` context, bounded in-memory queue (`drop-oldest`), background batch flushing, timeout, limited exponential backoff retry, recursion guard, and graceful shutdown.
- **Batch Metrics Ingestion API:** Dedicated `POST /api/v1/ingest` authenticated via project API key (separate from JWT dashboard routes), strict Zod stripping of unexpected/sensitive fields, size/batch limits, and idempotent duplicate prevention (`projectId + eventId`).
- **Analytics & Monitoring Dashboard:** Overview KPIs (Total Requests, Avg Latency, P95 Latency, Successful `2xx–3xx`, Client Errors `4xx`, Server Errors `5xx`, Server Error Rate, Active Endpoints), 5 Recharts visualizations, service/method/status/time-range (`15m`, `1h`, `24h`, `7d`) filters, and 15-second live polling toggle.
- **Request Explorer & Detail:** Searchable, filterable, sortable, backend-paginated request table with full metadata detail view (zero bodies, headers, cookies, or PII stored).
- **Endpoint Analytics & Error Monitoring:** Grouped endpoint performance (avg, P95, 5xx count/rate, last seen) and dedicated HTTP 5xx error grouping distinct from 4xx client errors.
- **Trace Timeline View:** Correlated spans rendered as a relative-offset waterfall timeline using `traceId`, `spanId`, and `parentSpanId`, plus `monitor.tracedFetch()` for explicit W3C `traceparent` propagation across services.
- **Runtime Service Dependency Map (Phase 9):** Automatically discovers caller-to-callee edges from distributed spans and renders an interactive React Flow architecture graph with service health indicators.
- **Alert Rules & Automatic Incident Detection (Phase 10):** Configurable project/service/endpoint rules with hysteresis thresholds, consecutive breach/recovery evaluation, acknowledgement, and historical incident timelines.
- **SDK Health & Delivery Diagnostics (Phase 11):** Independent `SDKInstance` tracking for collected/delivered/dropped counters, drop reasons, queue pressure, retry/failure stats, and stale/stopped detection.
- **Active API Uptime Monitoring (Phase 12):** Scheduled `GET`/`HEAD` probes with SSRF destination validation, latency/status tracking, uptime percentages, outage periods, and automatic availability incidents.
- **Automated Webhook Notifications (Phase 13):** Persistent MongoDB outbox/delivery queue supporting Slack, Discord, and HMAC-signed custom webhooks with retries, filtering, and encrypted credentials.
- **Real-Time Dashboard Streaming (Phase 15):** Authenticated project-scoped Server-Sent Events (SSE) with heartbeat, backpressure bounds, and automatic REST resync (complemented by 15-second fallback polling).
- **Containerized Deployment (Phase 16):** Multi-stage Dockerfiles, Nginx reverse proxy with SSE support, persistent MongoDB volume, and optional demo/traffic/webhook-receiver Compose profiles.
- **Demonstration App & Traffic Generator:** Separate Express app integrating `@traceops/sdk` with normal, parameterized, POST, slow, and failing endpoints, plus a 4-service distributed tracing demo and synthetic traffic generators.

---

## Technologies Used

- **Frontend:** React 18, Vite 6, React Router 6, Axios, Tailwind CSS v4, Recharts, Lucide React, React Context
- **Backend:** Node.js 22 (LTS), Express 4, Mongoose 8, Zod, JSON Web Tokens, bcrypt, Helmet, CORS, express-rate-limit, Pino
- **Database:** MongoDB Atlas (TTL retention index, compound query indexes, aggregation pipelines)
- **SDK:** Vanilla JavaScript (ES modules), `node:crypto`, `node:perf_hooks`, `node:async_hooks`, native `fetch`
- **Testing & Tooling:** Vitest, Supertest, React Testing Library, `mongodb-memory-server`, ESLint, Prettier, GitHub Actions, npm workspaces

---

## Architecture

```text
External Client
      |
      v
Monitored Express App (demo-app / user app)
      |
      v
@traceops/sdk Middleware (monotonic timing, route templates, no bodies/PII)
      |
      v
Bounded In-Memory EventQueue (batchSize, flushInterval, maxQueueSize, drop-oldest)
      |  (async background POST + timeout + limited backoff retry)
      v
POST /api/v1/ingest (API key hash auth + Zod validation + E11000 dedup)
      |
      v
MongoDB Atlas (User, Project, RequestEvent + configurable TTL index)
      |
      v
JWT-Protected Analytics, Explorer & Trace APIs (ownership-scoped aggregations)
      |
      v
React Dashboard (polling every 15s when Live mode is enabled)
```

See [docs/architecture.md](docs/architecture.md) for module boundaries, design decisions, and indexes.

---

## Project Folder Structure

```text
traceops/
├── client/                  # React + Vite + Tailwind + Recharts frontend
│   ├── src/
│   │   ├── api/             # Axios client & API modules
│   │   ├── components/      # common/, charts/, layout/
│   │   ├── context/         # AuthContext, ToastContext
│   │   ├── hooks/           # useAsyncData (with polling)
│   │   ├── pages/           # Login, Register, Projects, Dashboard, Requests, etc.
│   │   └── utils/           # Formatting & SDK snippet builder
│   └── tests/               # React Testing Library tests
├── server/                  # Express + Mongoose modular monolith backend
│   ├── src/
│   │   ├── config/          # env, logger, db
│   │   ├── controllers/     # HTTP handlers
│   │   ├── middlewares/     # auth, apiKeyAuth, projectOwnership, validate, errorHandler
│   │   ├── models/          # 11 Mongoose models (User, Project, RequestEvent, AlertRule, Incident, SDKInstance, UptimeMonitor, UptimeCheck, NotificationIntegration, NotificationEvent, NotificationDelivery)
│   │   ├── routes/          # health, auth, project, ingest, analytics
│   │   ├── services/        # Business logic & MongoDB aggregations
│   │   ├── utils/           # AppError, apiKey, jwt, metrics, response, asyncHandler
│   │   └── validators/      # Zod schemas
│   └── tests/               # Unit & mongodb-memory-server integration tests
├── sdk/                     # @traceops/sdk zero-dependency middleware package
│   ├── src/                 # index, middleware, collector, transport, context
│   ├── tests/               # Unit & live HTTP reliability tests
│   └── README.md
├── demo-app/                # Standalone monitored Express demo app & traffic generator
├── docs/                    # architecture, api, testing, limitations, code0-experience
├── .github/workflows/ci.yml # Lint, format check, tests, and client build CI
├── eslint.config.js
├── .prettierrc
├── package.json             # npm workspaces root
└── LICENSE
```

---

## Prerequisites

- **Node.js** `>= 20.0.0` (developed & tested on `v22.18.0`)
- **npm** `>= 10`
- **MongoDB Atlas** cluster (or any MongoDB instance) for running the live server. _(Automated tests use `mongodb-memory-server` and need no Atlas connection.)_

---

## Installation & Environment Configuration

1. Clone the repository and install dependencies across all workspaces:

   ```bash
   git clone <your-repo-url>
   cd TraceOps
   npm install
   ```

2. Create local `.env` files from the provided examples (never commit `.env` files):

   ```bash
   cp server/.env.example server/.env
   cp client/.env.example client/.env
   cp demo-app/.env.example demo-app/.env
   ```

3. Configure **`server/.env`**:
   - `MONGODB_URI`: your MongoDB Atlas `mongodb+srv://...` connection string (ensure your IP is allowed in Atlas **Network Access**).
   - `JWT_SECRET`: a cryptographically random string of at least 32 characters (e.g., `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`).
   - `EVENT_RETENTION_DAYS`: TTL retention for request events (default: `7`).
   - `INGEST_MAX_BATCH_SIZE`: maximum events per ingestion POST (default: `100`).
   - `INGEST_BODY_LIMIT`: Express JSON limit for ingestion (default: `256kb`).

4. Configure **`client/.env`**:
   - `VITE_API_BASE_URL=http://localhost:4000/api/v1` (or omit to use the Vite dev proxy).

---

## Running TraceOps with Docker Compose (Recommended)

```bash
bash scripts/setup-docker.sh   # Generates .env with random secrets
docker compose up --build -d   # Starts mongodb, backend, and frontend (Nginx)
bash scripts/smoke-test.sh     # End-to-end readiness, auth, ingest, and cleanup check
```

Dashboard URL: `http://localhost:8080`. See [docs/docker-deployment.md](docs/docker-deployment.md) for optional `demo`/`traffic`/`webhook-test` profiles, backup/restore, MongoDB Atlas override, and troubleshooting.

---

## Running TraceOps Locally (Non-Docker)

Start backend and frontend in separate terminals:

```bash
# Terminal 1: Backend (http://localhost:4000)
npm run dev:server

# Terminal 2: Frontend (http://localhost:5173)
npm run dev:client
```

Verify backend health:

```bash
curl http://localhost:4000/health
```

---

## SDK Integration

```javascript
import express from "express";
import { createTraceOps } from "@traceops/sdk";

const app = express();

const monitor = createTraceOps({
  apiKey: process.env.TRACEOPS_API_KEY,
  serviceName: "order-service",
  endpoint: "http://localhost:4000/api/v1/ingest",
  batchSize: 20,
  flushInterval: 5000,
  ignorePaths: ["/health"]
});

app.use(monitor.middleware);

// Call monitor.shutdown() during graceful termination
process.on("SIGTERM", async () => {
  await monitor.shutdown();
  process.exit(0);
});
```

See [sdk/README.md](sdk/README.md) for all configuration options, privacy guarantees, and the `drop-oldest` delivery policy.

---

## Demonstration Application

1. Sign in to TraceOps (`http://localhost:5173`), create a project, and copy the one-time **API key**.
2. Set `TRACEOPS_API_KEY` in `demo-app/.env`.
3. Start the demo app and generate **clearly labeled synthetic demo traffic**:
   ```bash
   # Terminal 3: Demo Express app (http://localhost:5001)
   npm run dev:demo

   # Terminal 4: Send 40 mixed demo requests
   npm run demo:traffic -- --count 40 --interval 200
   ```

Demo endpoints: `GET /health`, `GET /api/products`, `GET /api/products/:id`, `POST /api/orders`, `GET /api/slow`, `GET /api/failure`.

---

## API Documentation

Full endpoint reference, request/response envelopes, query parameters, and error codes are documented in [docs/api.md](docs/api.md).

---

## Multi-Service Distributed Tracing Demo (Phase 8)

Run all 4 independent Express services (`api-gateway` `5001`, `order-service` `5002`, `inventory-service` `5003`, `payment-service` `5004`) communicating over real HTTP with W3C `traceparent` propagation:

```bash
npm run dev:microservices
npm run demo:traces
```

Open **Traces** in the dashboard to search, filter, and inspect interactive hierarchical waterfall timelines, and open **Service Map** (`/projects/:projectId/dependencies`) to explore the automatically discovered runtime service dependency graph built with React Flow. See [demo-app/README.md](demo-app/README.md) for details.

---

## Testing & Verification

```bash
npm test              # Runs server, sdk, client, and demo-app suites
npm run lint          # ESLint across all workspaces
npm run format:check  # Prettier verification
npm run build         # Vite production build
```

**Latest actual verified results** (see [docs/testing.md](docs/testing.md)):

- `npm test`: **228/228 tests passed across 61 test files** (`server`: 139/139, `sdk`: 43/43, `client`: 42/42, `demo-app`: 4/4)
- `npm run lint`: **Passed** (0 errors, 3 `no-console` warnings in standalone example/receiver scripts)
- `npm run format:check`: **Passed**
- `npm run build`: **Passed** (0 warnings)

---

## Screenshots / Demo

Live captures of TraceOps running against real telemetry generated by the 4-service demo stack are stored in [`docs/screenshots/`](docs/screenshots/) (37 PNG captures across all views, forms, mobile layout, error states, and cross-user isolation).

| View                              | Screenshot                                                  |
| --------------------------------- | ----------------------------------------------------------- |
| Monitoring Dashboard              | ![Dashboard](docs/screenshots/p-dashboard.png)              |
| Request Explorer                  | ![Requests](docs/screenshots/p-requests.png)                |
| Distributed Trace Waterfall       | ![Trace Waterfall](docs/screenshots/c6-trace-waterfall.png) |
| Service Dependency Map            | ![Service Map](docs/screenshots/c5-service-map.png)         |
| Incident Detail & Timeline        | ![Incident Detail](docs/screenshots/c4-incident-detail.png) |
| SDK Health & Instance Diagnostics | ![SDK Health](docs/screenshots/c5-sdk-instance.png)         |
| Active Uptime Monitoring          | ![Uptime](docs/screenshots/c2-uptime-detail.png)            |
| Webhook Notifications & Delivery  | ![Notifications](docs/screenshots/c2-delivery-detail.png)   |

---

## AI Development Experience & Code0 Activities

Development used the **Code0** VS Code extension (`frigga.code0`) alongside independent code review and automated test execution. Four genuine Code0 sessions are recorded in [docs/code0-experience.md](docs/code0-experience.md):

1. **Architecture understanding** — mapped all five workspaces, middleware ordering, 11 Mongoose models, and module boundaries.
2. **SDK batching & delivery review** — reviewed queue capacity, flush intervals, retries, backoff trade-offs (no jitter), and idempotent ingestion.
3. **Ingestion validation & retry audit** — verified all-or-nothing HTTP `400` rejection with no SDK retry; independent verification caught a Code0 misread (`5 hours` reported vs actual `5 minutes` for `MAX_FUTURE_SKEW_MS`).
4. **Refactoring `GET /auth/me`** — removed the redundant second `User.findById` query in `server/src/controllers/auth.controller.js` by returning `req.user` directly (verified with `auth.test.js`).

---

## Known Limitations

- In-memory SDK queue does not guarantee delivery on crashes or queue saturation (`drop-oldest`).
- Unmatched `404` routes normalize to `/unmatched`; fallback paths redact numeric/ObjectId/UUID segments.
- P95 latency is computed over a bounded sample of up to `10,000` recent matching events per query.
- Distributed tracing supports explicit W3C `traceparent` propagation via `monitor.tracedFetch()` and `createTraceHeaders()` (no automatic monkey-patching of global `fetch`, database drivers, or message queues).
- Single-process architecture for background schedulers (incidents, uptime, webhook worker) and the in-memory SSE event dispatcher.
- `npm audit --omit=dev` reports **8 vulnerabilities** (1 moderate, 4 high, 3 critical) across transitive/direct packages whose fixes require breaking major upgrades: `mongodb`/`mongoose` (`mongoose@9`), `react-router`/`react-router-dom` (`react-router-dom@7`), `tar`/`@mapbox/node-pre-gyp`/`bcrypt` (`bcrypt@6`), and `zod` (`zod@4`).
- Docker Compose configuration is included, though container builds/runs must be executed on a host with Docker Engine installed.

Full details: [docs/limitations.md](docs/limitations.md).

---

## Future Improvements

- Multi-replica coordination (MongoDB lease locks for schedulers/workers and Redis Pub/Sub or Change Streams for SSE fan-out).
- `HttpOnly` cookie session storage with refresh token rotation and token revocation lists.
- Optional persistent disk spooling and automatic instrumentation plugins for database/HTTP clients in `@traceops/sdk`.
- Major-version upgrades to `mongoose@9`, `react-router-dom@7`, `bcrypt@6`, and `zod@4` with full regression verification.
- Email/SMS notification channels and automated webhook encryption key rotation.
- Multi-region uptime probing and TLS certificate expiry alerting.
