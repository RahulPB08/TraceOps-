FROM node:22-bookworm-slim AS deps

WORKDIR /app

COPY package.json package-lock.json ./
COPY server/package.json ./server/package.json
COPY client/package.json ./client/package.json
COPY sdk/package.json ./sdk/package.json
COPY demo-app/package.json ./demo-app/package.json

RUN npm ci --omit=dev --workspace=server --include-workspace-root=false

FROM node:22-bookworm-slim AS runtime

WORKDIR /app

ENV NODE_ENV=production

COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --from=deps --chown=node:node /app/server/package.json ./server/package.json
COPY --chown=node:node package.json ./package.json
COPY --chown=node:node server/src ./server/src

WORKDIR /app/server

USER node

EXPOSE 4000

CMD ["node", "src/server.js"]
