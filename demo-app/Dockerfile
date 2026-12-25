FROM node:22-bookworm-slim AS deps

WORKDIR /app

COPY package.json package-lock.json ./
COPY server/package.json ./server/package.json
COPY client/package.json ./client/package.json
COPY sdk/package.json ./sdk/package.json
COPY demo-app/package.json ./demo-app/package.json

RUN npm ci --omit=dev --workspace=demo-app --workspace=sdk --include-workspace-root=false

FROM node:22-bookworm-slim AS runtime

WORKDIR /app

ENV NODE_ENV=production

COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json ./package.json
COPY --chown=node:node sdk/package.json ./sdk/package.json
COPY --chown=node:node sdk/src ./sdk/src
COPY --chown=node:node demo-app ./demo-app

WORKDIR /app/demo-app

USER node

CMD ["node", "scripts/startAll.js"]
