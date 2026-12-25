#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${TRACEOPS_SMOKE_URL:-http://127.0.0.1:${TRACEOPS_PORT:-8080}}"
EMAIL="smoke-$(date +%s)@example.com"
PASSWORD="SmokeTestPass123!"

echo "Checking frontend at ${BASE_URL}/ ..."
curl -fsS --max-time 10 "${BASE_URL}/" >/dev/null

echo "Checking backend readiness through proxy ..."
curl -fsS --max-time 10 "${BASE_URL}/health/ready" | grep -q '"status":"ready"'

echo "Testing auth registration + project creation + telemetry ingestion ..."
REG_JSON="$(curl -fsS --max-time 10 -X POST "${BASE_URL}/api/v1/auth/register" \
  -H "Content-Type: application/json" \
  -d "{\"name\":\"Smoke Test\",\"email\":\"${EMAIL}\",\"password\":\"${PASSWORD}\"}")"

TOKEN="$(node -e "const d = JSON.parse(process.argv[1]); console.log(d.data.token || '');" "${REG_JSON}")"
test -n "${TOKEN}"

PROJ_JSON="$(curl -fsS --max-time 10 -X POST "${BASE_URL}/api/v1/projects" \
  -H "Authorization: Bearer ${TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{"name":"Docker Smoke Test"}')"

PROJECT_ID="$(node -e "const d = JSON.parse(process.argv[1]); console.log(d.data.project.id || '');" "${PROJ_JSON}")"
API_KEY="$(node -e "const d = JSON.parse(process.argv[1]); console.log(d.data.apiKey || '');" "${PROJ_JSON}")"
test -n "${PROJECT_ID}" && test -n "${API_KEY}"

NOW_ISO="$(node -e "console.log(new Date().toISOString())")"
curl -fsS --max-time 10 -X POST "${BASE_URL}/api/v1/ingest" \
  -H "x-api-key: ${API_KEY}" \
  -H "Content-Type: application/json" \
  -d "{\"events\":[{\"eventId\":\"smoke-$(date +%s)\",\"requestId\":\"smoke-req-1\",\"traceId\":\"11111111111111111111111111111111\",\"spanId\":\"1111111111111111\",\"parentSpanId\":null,\"traceFlags\":\"01\",\"serviceName\":\"smoke-service\",\"method\":\"GET\",\"route\":\"/smoke\",\"statusCode\":200,\"durationMs\":12,\"outcome\":\"completed\",\"startedAt\":\"${NOW_ISO}\",\"completedAt\":\"${NOW_ISO}\"}]}" \
  | grep -q '"accepted":1'

echo "Verifying overview API ..."
curl -fsS --max-time 10 "${BASE_URL}/api/v1/projects/${PROJECT_ID}/overview?range=1h" \
  -H "Authorization: Bearer ${TOKEN}" | grep -q '"totalRequests":1'

echo "Cleaning up disposable smoke-test project ..."
curl -fsS --max-time 10 -X DELETE "${BASE_URL}/api/v1/projects/${PROJECT_ID}" \
  -H "Authorization: Bearer ${TOKEN}" >/dev/null

echo "Smoke test PASSED."
