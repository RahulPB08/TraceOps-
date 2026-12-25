# Known Limitations

TraceOps is intentionally scoped as a lightweight, complete MVP for API monitoring and request tracing — not a production-scale replacement for Datadog, Grafana, or OpenTelemetry collectors.

## SDK & Delivery Guarantees

- **No guaranteed delivery:** Events are buffered in an in-memory queue (`maxQueueSize: 1000` by default). Events can be lost on sudden process crashes (`SIGKILL`), when the queue fills up (`drop-oldest` policy), or after retry attempts are exhausted.
- **No persistent disk spooling:** Monitoring events are not written to disk when the TraceOps backend is unreachable.
- **Route template fallback:** When Express cannot populate `req.route.path` (for example, unmatched routes or custom middleware responses), `404` responses are grouped under `/unmatched` to prevent unbounded route cardinality, and other fallback paths strip query strings and replace numeric IDs, UUIDs, and 24-character ObjectIds with `:id`.

## Analytics & Tracing

- **Bounded P95 sampling:** Exact nearest-rank P95 latency is calculated over up to `10,000` recent matching events (`MAX_PERCENTILE_SAMPLE`) per query to keep memory usage bounded on free-tier MongoDB Atlas clusters.
- **Span cap per trace:** Trace detail views fetch up to `500` spans sorted by `startedAt`.
- **Distributed tracing scope:** The SDK parses incoming W3C `traceparent` headers and provides `createTraceHeaders()` for explicit outgoing request propagation, and the UI displays hierarchical spans using `parentSpanId` and `offsetMs`. Automatic monkey-patching of outgoing HTTP clients (such as `http.request` or global `fetch`) is **not** implemented.
- **Polling updates:** The dashboard uses periodic 15-second polling rather than WebSockets.
- **Retention:** Request events automatically expire via a MongoDB TTL index on `receivedAt` (default `7` days, configurable via `EVENT_RETENTION_DAYS`).

## Security & Dependencies

- **MongoDB Atlas IP allowlist:** Connecting to Atlas requires adding your IP address under **Atlas → Network Access**.
- **Client token storage:** The React frontend stores JWTs in `localStorage` for simplicity across local development ports. Production deployments should evaluate `HttpOnly`, `SameSite`, `Secure` cookies and token revocation lists.
- **Pending major-version dependency advisories (`npm audit --omit=dev`):**
  - `mongodb` (transitive via `mongoose@8.x`) — upstream fix requires breaking upgrade to `mongoose@9`.
  - `react-router` (transitive via `react-router-dom@6.x`) — upstream fix requires breaking upgrade to `react-router-dom@7`.
  - `tar` (install-time transitive dependency via `bcrypt@5`'s `node-pre-gyp`).
    These were intentionally left untouched rather than running `npm audit fix --force` before assessment submission.
