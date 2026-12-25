# Changelog

All notable changes to `@traceops/sdk` are documented here.
This project adheres to [Semantic Versioning](https://semver.org/). Pre-`1.0.0` releases may include documented API adjustments.

## 0.1.0

### Added

- Independently installable ESM-only Node.js SDK (`>=20.0.0`) with zero runtime dependencies.
- Express monitoring middleware with monotonic timing (`performance.now()`), route template normalization, single-shot completion/abort capture, and recursion guard.
- W3C Trace Context (`traceparent`) parsing, validation, `AsyncLocalStorage` context isolation, `createTraceHeaders()`, and explicit `tracedFetch()` propagation without global `fetch` monkey-patching.
- Bounded in-memory event queue (`drop-oldest` overflow policy), batch delivery, request timeout, and bounded exponential backoff retry.
- SDK health diagnostics (`getStats()`, `reportHealth()`) maintaining `eventsCollected === eventsDelivered + eventsDropped + queuedEvents + inFlightEvents`, monotonic snapshot sequence numbers, and graceful shutdown markers.
- `enabled: false` no-op mode and idempotent `shutdown()` handling.
- Dynamic `SDK_VERSION` derivation from `package.json`.
- TypeScript declaration file (`types/index.d.ts`) and standalone basic Express example (`examples/basic-express`).
