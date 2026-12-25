#!/usr/bin/env bash
set -euo pipefail

if ! command -v docker >/dev/null 2>&1; then
  echo "Error: Docker is not installed or not in PATH." >&2
  exit 1
fi

if ! docker compose version >/dev/null 2>&1; then
  echo "Error: Docker Compose V2 is required." >&2
  exit 1
fi

if [ -f .env ]; then
  echo ".env already exists; leaving existing secrets untouched."
else
  cp .env.example .env

  gen_hex() {
    if command -v openssl >/dev/null 2>&1; then
      openssl rand -hex 32
    else
      node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
    fi
  }

  JWT_VAL="$(gen_hex)"
  ENC_VAL="$(gen_hex)"
  ROOT_PW="$(gen_hex)"
  APP_PW="$(gen_hex)"

  sed -i "s|^JWT_SECRET=.*|JWT_SECRET=${JWT_VAL}|" .env
  sed -i "s|^TRACEOPS_WEBHOOK_ENCRYPTION_KEY=.*|TRACEOPS_WEBHOOK_ENCRYPTION_KEY=${ENC_VAL}|" .env
  sed -i "s|^MONGO_INITDB_ROOT_PASSWORD=.*|MONGO_INITDB_ROOT_PASSWORD=${ROOT_PW}|" .env
  sed -i "s|^MONGO_APP_PASSWORD=.*|MONGO_APP_PASSWORD=${APP_PW}|" .env

  chmod 600 .env
  echo "Created .env with generated random secrets (mode 0600)."
fi

docker compose config --quiet
echo "Compose configuration is valid. Start TraceOps with: docker compose up --build -d"
