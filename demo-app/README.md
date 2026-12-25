# TraceOps Demonstration Applications

This workspace provides two demonstration modes using `@traceops/sdk`:

1. **Single-Service Demo Store API** (`src/server.js`, `src/traffic.js`) — lightweight single Express app from Phases 3–7.
2. **Multi-Service Distributed Tracing Demo** (`gateway/`, `order-service/`, `inventory-service/`, `payment-service/`) — four independently running Express services communicating over real HTTP with W3C `traceparent` propagation.

## Multi-Service Architecture

```text
Client
  |
  v
API Gateway (port 5001)
  |  tracedFetch (traceparent)
  v
Order Service (port 5002)
  ├── Inventory Service (port 5003)
  └── Payment Service (port 5004)
```

All four services report to the same TraceOps project using distinct `serviceName` values.

## Setup

1. Copy `.env.example` to `.env` and paste your TraceOps project API key (`TRACEOPS_API_KEY`).
2. Start all four services (each runs in its own OS process):
   ```bash
   npm run dev:microservices
   ```
   Or start them individually in separate terminals:
   ```bash
   npm run start:inventory --workspace=demo-app
   npm run start:payment --workspace=demo-app
   npm run start:order --workspace=demo-app
   npm run start:gateway --workspace=demo-app
   ```
3. Generate all 7 tracing scenarios (success, parallel calls, slow inventory, inventory failure, payment failure, downstream timeout, and 4 concurrent orders):
   ```bash
   npm run demo:traces
   ```
4. Inspect the resulting traces on the TraceOps dashboard under **Traces**.
   _(All payment and order flows are simulated — no real payment gateways or financial data are used.)_
