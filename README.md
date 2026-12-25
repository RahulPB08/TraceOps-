# TraceOps

Lightweight API monitoring and request tracing platform built with the MERN stack.

> **Status:** Phase 3 (Monitoring SDK, Ingestion API & Demo App) complete. Full documentation, screenshots, and Code0 development notes will be updated incrementally across phases.

## Project Structure (Phase 1)

```text
traceops/
├── client/          # React + Vite + Tailwind CSS frontend
├── server/          # Express + Mongoose + Zod + Pino backend
├── eslint.config.js # Shared ESLint flat config
├── .prettierrc      # Shared Prettier formatting rules
├── package.json     # Root npm workspaces configuration
└── LICENSE
```

## Quick Start

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables:
   ```bash
   cp server/.env.example server/.env
   cp client/.env.example client/.env
   ```
   Update `server/.env` with your **MongoDB Atlas** connection string (`MONGODB_URI`) and a strong random `JWT_SECRET` (at least 32 characters). Make sure your current IP address is allowed in Atlas **Network Access**.
   Automated backend tests use `mongodb-memory-server`, so running `npm test` does not require a live Atlas cluster.
3. Run development servers (in separate terminals):
   ```bash
   npm run dev:server
   npm run dev:client
   ```
4. Verify health check:
   ```bash
   curl http://localhost:4000/health
   ```
5. Run tests and linting:
   ```bash
   npm test
   npm run lint
   npm run format:check
   ```
# TraceOps-
