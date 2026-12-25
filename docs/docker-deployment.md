# Docker Compose Deployment Guide

TraceOps includes a production-oriented, single-host **Docker Compose V2** deployment covering the core platform (`frontend`, `backend`, `mongodb`) plus optional profiles (`demo`, `traffic`, `webhook-test`).

## Quick Start

```bash
git clone https://github.com/RahulPB08/TraceOps-.git
cd TraceOps-

# 1. Generate .env with random secrets (idempotent; preserves existing .env)
bash scripts/setup-docker.sh

# 2. Build and start core services
docker compose up --build -d

# 3. Verify health & end-to-end functionality
docker compose ps
bash scripts/smoke-test.sh
```

Open **`http://localhost:8080`**.

## Architecture & Networks

- **`frontend` (`nginx:1.27-alpine`, host `127.0.0.1:8080`):** Serves static Vite production build (`client/dist`), handles SPA routing, proxies `/api/` and `/health`, and disables buffering/compression/caching specifically for `GET /api/v1/projects/:projectId/events/stream` (SSE).
- **`backend` (`node:22-bookworm-slim`, non-root `node` user, internal port `4000`):** Express API + in-process `IncidentScheduler`, `UptimeScheduler`, `NotificationWorker`, and `sseConnectionManager`. Readiness checked at `/health/ready` (liveness at `/health/live`).
- **`mongodb` (`mongo:7.0`, internal only — no host port published):** Authenticated standalone MongoDB using named volume `mongodb_data`. On first initialization of an empty volume, `docker/mongodb/init-app-user.js` creates a dedicated `readWrite` application user.
  - _Why standalone instead of a replica set?_ Phase 13 uses deterministic `eventId` outbox deduplication without multi-document MongoDB transactions, keeping single-host setup simple.
- **Networks:** `application-network` (`frontend` ↔ `backend` ↔ `demo`), `database-network` (`backend` ↔ `mongodb`), `demo-network` (inter-service demo calls + `traffic-generator`).

## Optional Profiles

After creating a project in the dashboard and setting `TRACEOPS_DEMO_API_KEY` in `.env`:

```bash
# Start 4-service distributed tracing demo
docker compose --profile demo up --build -d

# Generate bounded synthetic demo traffic
docker compose --profile demo --profile traffic up --build

# Start optional local HMAC-verifying webhook receiver (internal port 5055)
docker compose --profile webhook-test up --build -d
```

For local-only demo uptime/webhook testing inside Docker, set `NODE_ENV=development` and add explicit exact-origin allowlists (`UPTIME_DEV_ALLOWLIST` / `WEBHOOK_DEV_ALLOWLIST`) in `.env`. These allowlists are **ignored** when `NODE_ENV=production`.

## External MongoDB Atlas

To use MongoDB Atlas instead of the bundled container, set `MONGODB_URI` in `.env` (pointing to your Atlas cluster).

## Persistence, Backup & Restore

Normal shutdown (preserves `mongodb_data`):

```bash
docker compose down
```

Destructive reset (permanently deletes all stored monitoring data!):

```bash
docker compose down -v
```

Backup / restore (run from host with credentials passed via container env so passwords aren't hardcoded in history):

```bash
# Dump
docker compose exec -T mongodb sh -c 'mongodump --username="$MONGO_APP_USERNAME" --password="$MONGO_APP_PASSWORD" --authenticationDatabase=traceops --db=traceops --archive --gzip' > traceops-backup.gz

# Restore (verify on a disposable instance before touching live data)
cat traceops-backup.gz | docker compose exec -T mongodb sh -c 'mongorestore --username="$MONGO_APP_USERNAME" --password="$MONGO_APP_PASSWORD" --authenticationDatabase=traceops --archive --gzip'
```

## Logs & Troubleshooting

```bash
docker compose logs -f backend
docker compose logs --tail=100 mongodb
```

- **Port already in use:** Change `TRACEOPS_PORT` and `TRACEOPS_PUBLIC_URL` in `.env`.
- **MongoDB auth failure:** `init-app-user.js` runs only when `mongodb_data` is empty. If credentials changed after initialization, either restore the original passwords or update the user inside `mongosh`.
- **Delayed SSE updates:** Ensure requests go through Nginx `/api/v1/projects/:id/events/stream` where `proxy_buffering off`, `gzip off`, and `proxy_read_timeout 90s` are set.
- **Public HTTPS production:** Place a TLS-terminating reverse proxy (e.g., Caddy, Nginx + Certbot, or cloud load balancer) in front of `frontend`, keep `NODE_ENV=production`, and set `TRACEOPS_PUBLIC_URL` to your `https://` origin.

## Important Limitations

- Single backend replica only (in-process schedulers and SSE dispatcher).
- Ordinary `.env` files are suitable for local/single-host setups; use a dedicated secret manager for production.
- Docker Compose startup ordering does not guarantee permanent DB availability.
- Docker build/runtime execution was **not** performed in the current development sandbox because Docker Engine is not installed in that environment; GitHub Actions (`docker-compose-smoke` job in `.github/workflows/ci.yml`) performs full container build and smoke testing on `ubuntu-latest`.
