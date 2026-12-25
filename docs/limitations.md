# Known Limitations

TraceOps is intentionally scoped as a lightweight, complete MVP for API monitoring and request tracing — not a production-scale replacement for Datadog, Grafana, or OpenTelemetry collectors.

## SDK & Delivery Guarantees

- **No guaranteed delivery:** Events are buffered in an in-memory queue (`maxQueueSize: 1000` by default). Events can be lost on sudden process crashes (`SIGKILL`), when the queue fills up (`drop-oldest` policy), or after retry attempts are exhausted.
- **No persistent disk spooling:** Monitoring events are not written to disk when the TraceOps backend is unreachable.
- **Route template fallback:** When Express cannot populate `req.route.path` (for example, unmatched routes or custom middleware responses), `404` responses are grouped under `/unmatched` to prevent unbounded route cardinality, and other fallback paths strip query strings and replace numeric IDs, UUIDs, and 24-character ObjectIds with `:id`.

## Analytics & Tracing

- **Bounded P95 sampling:** Exact nearest-rank P95 latency is calculated over up to `10,000` recent matching events (`MAX_PERCENTILE_SAMPLE`) per query to keep memory usage bounded on free-tier MongoDB Atlas clusters.
- **Span cap per trace:** Trace detail views fetch up to `500` spans sorted by `startedAt`.
- **Distributed tracing scope:** The SDK parses/validates incoming W3C `traceparent` headers (`version 00`), preserves `traceFlags`, and provides `monitor.tracedFetch()` and `createTraceHeaders()` for explicit outgoing HTTP propagation (with optional `allowedTraceOrigins`). Automatic monkey-patching of outgoing HTTP clients, database drivers, or message queues is **not** implemented.
- **Clock skew across services:** Individual span durations use a local monotonic clock (`performance.now()`), while cross-service waterfall offsets and trace totals use wall-clock timestamps (`startedAt`/`completedAt`), so clock differences between separate hosts can shift bar alignment.
- **Incomplete traces:** Independent SDK instances flush their queues asynchronously; traces may briefly appear incomplete with unresolved parent warnings until all participating services finish flushing.
- **Exclusive span execution time:** Only inclusive span durations are shown (self/exclusive time accounting for overlapping child intervals is omitted).
- **Real-time updates:** Dashboard updates use authenticated Server-Sent Events (SSE, Phase 15) with automatic REST resync and periodic polling fallback.
- **Retention:** Request events automatically expire via a MongoDB TTL index on `receivedAt` (default `7` days, configurable via `EVENT_RETENTION_DAYS`).

## Runtime Service Dependency Mapping (Phase 9)

- **Runtime vs. static discovery:** Only observed interactions between **instrumented** services appear. Uninstrumented services, external third-party APIs, and databases without explicit tracing spans are absent.
- **Logical service names:** `serviceName` aggregates all running instances of a logical service together.
- **Downstream processing latency:** Edge latency uses the downstream server span duration (`durationMs`), not full caller-side network round-trip time.
- **Passive health indicators:** Threshold-based statuses (`unknown` below 20 requests; `warning` ≥5% 5xx or ≥1000ms P95; `critical` ≥10% 5xx or ≥2000ms P95) are informational and do not identify root cause or distinguish idle services from offline ones.
- **Window & retention bounds:** Relationships disappear when outside the selected time window or expired by TTL retention. Graph queries cap scanned events at `10,000` (`metadata.truncated` indicates partial results).

## Automatic Incident Detection (Phase 10)

- **Single-process scheduler:** The background incident scheduler is designed for a single backend process. Running multiple backend replicas simultaneously would require MongoDB lease coordination.
- **Rolling windows & detection delay:** Evaluation windows roll continuously and may overlap across consecutive ticks; alert detection lags by evaluation interval × `consecutiveBreaches`.
- **External notifications:** Phase 10 detects and manages incidents inside TraceOps; external Slack, Discord, and custom webhook delivery was added in Phase 13 (email/SMS channels are not included).
- **Retention mismatch:** Underlying `RequestEvent` records expire via TTL (default 7 days) while historical `Incident` records are preserved, so reconstructed metric charts on older incidents may be sparse.
- **Passive monitoring only:** Zero requests (`insufficient_data`) never open or resolve incidents and cannot distinguish an idle service from an offline one.

## SDK Health Monitoring & Diagnostics (Phase 11)

- **Lifetime cumulative counters only:** `SDKInstance` stores the latest cumulative snapshot per instance (`30`-day TTL on `lastSeenAt`). A separate historical `SDKHealthSnapshot` collection and `/sdk-health/timeseries` endpoint were intentionally omitted for the MVP to keep storage minimal.
- **Stale vs. stopped:** Instances that complete `monitor.shutdown()` report `isShutdown: true` and appear as `stopped`. Hard crashes (`SIGKILL`) or network partitions appear as `stale` after `max(reportIntervalMs * 3, 60s) + 30s` without a snapshot.
- **No automatic incident rules for SDK health:** Phase 11 surfaces reliability warning banners on the Dashboard and SDK Health pages plus separate `sdkHealth` badges on Service Map nodes, without extending Phase 10's incident scheduler rules yet.
- **Bounded instances per project:** Projects track up to `200` active `SDKInstance` documents (`429 SDK_INSTANCE_LIMIT_REACHED` beyond that cap).

## Active API Uptime Monitoring (Phase 12)

- **Single-location probing:** Checks run from the TraceOps backend host's network location and cannot establish global availability.
- **Observation-based estimates:** Availability and outage timestamps are derived from periodic checks (default `60s`, min `30s`) and consecutive thresholds. Failures occurring between checks may go undetected.
- **Single-process scheduler:** Like Phase 10's incident scheduler, active uptime probing assumes one scheduler process; multi-replica coordination would require a MongoDB lease.
- **Public endpoints by default:** Production SSRF policy blocks loopback, private, CGNAT, link-local, multicast, reserved, and cloud metadata addresses, as well as non-80/443 ports and redirects. Local demonstration uses explicit exact-origin `UPTIME_DEV_ALLOWLIST` entries (ignored in production).
- **Synthetic probe marker:** Outgoing probes send `x-traceops-uptime-probe: 1` for identification. Existing request analytics still count any probe hitting an SDK-monitored app as a normal incoming request.
- **Unauthenticated endpoints only:** Custom auth headers, `POST`/`PUT`/`PATCH`/`DELETE` probes, browser synthetics, TLS expiry alerting, and external notifications are outside Phase 12 scope.
- **Check history retention:** `UptimeCheck` records expire via TTL (`UPTIME_CHECK_RETENTION_DAYS`, default `14` days). At `60s` interval, one monitor writes ~1,440 checks/day (~20,160 checks per 14 days).

## Automated Webhook Notifications (Phase 13)

- **At-least-once delivery, not exactly-once:** Ambiguous failures (e.g., crash after receiver accepted a POST) can cause duplicate external deliveries. Custom webhook receivers should deduplicate using `eventId` / `X-TraceOps-Delivery-Id`.
- **Single worker process & outbox consistency:** The worker uses atomic MongoDB claims and lease recovery for crash safety, but assumes a single backend worker process. Outbox emission uses deterministic `eventId` deduplication without multi-document MongoDB transactions.
- **Encryption key management:** `TRACEOPS_WEBHOOK_ENCRYPTION_KEY` is required in production. Losing or rotating it without re-encryption renders stored webhook credentials unreadable. Key rotation is not yet automated.
- **Provider acceptance vs. human acknowledgement:** `delivered` means the provider accepted the HTTP POST (`2xx`), not that a user read the alert.
- **Public HTTPS destinations in production:** Private/loopback webhook targets are blocked by SSRF policy in production; local testing uses exact-origin `WEBHOOK_DEV_ALLOWLIST` entries. Email, SMS, Slack/Discord bots, and escalation policies are outside Phase 13 scope.

## Real-Time SSE Streaming (Phase 15)

- **Single-instance in-memory dispatcher:** `monitoringEvents` distributes events within a single backend process. Multi-replica deployments would require Redis Pub/Sub or MongoDB Change Streams (replica set required).
- **Transient notifications (no durable replay):** SSE events are not stored in MongoDB; reconnects recover authoritative state by refreshing REST APIs.
- **Sampled live summaries:** `telemetry.batch_ingested` includes up to `10` safe request summaries per batch (`sampled: true` when larger). Historical REST APIs remain authoritative.
- **Connection bounds:** Defaults are `5` streams/user, `25`/project, `500`/instance, `30`-minute max lifetime, `20s` heartbeat (`60s` client inactivity watchdog), and `256 KiB` slow-client backpressure disconnect.

## Security & Dependencies

- **MongoDB Atlas IP allowlist:** Connecting to Atlas requires adding your IP address under **Atlas → Network Access**.
- **Client token storage:** The React frontend stores JWTs in `localStorage` for simplicity across local development ports. Production deployments should evaluate `HttpOnly`, `SameSite`, `Secure` cookies and token revocation lists.
- **Pending major-version dependency advisories (`npm audit --omit=dev` — 8 vulnerabilities: 1 moderate, 4 high, 3 critical):**
  - `mongodb` / `mongoose` (critical) — upstream fix requires breaking upgrade to `mongoose@9`.
  - `react-router` / `react-router-dom` (high) — upstream fix requires breaking upgrade to `react-router-dom@7`.
  - `tar` / `@mapbox/node-pre-gyp` / `bcrypt` (critical) — upstream fix requires breaking upgrade to `bcrypt@6`.
  - `zod` (high) — upstream fix requires breaking upgrade to `zod@4`.
    These were intentionally left untouched rather than running `npm audit fix --force` before assessment submission.
