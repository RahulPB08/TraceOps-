const RECONNECT_SCHEDULE_MS = [1000, 2000, 4000, 8000, 16000, 30000];
const MAX_DELAY_MS = 30000;

export function getReconnectDelayMs(
  attempt,
  { randomFn = Math.random, serverRetryMs = null } = {}
) {
  if (typeof serverRetryMs === "number" && serverRetryMs >= 1000) {
    return Math.min(MAX_DELAY_MS, serverRetryMs);
  }
  const idx = Math.min(Math.max(0, attempt - 1), RECONNECT_SCHEDULE_MS.length - 1);
  const base = RECONNECT_SCHEDULE_MS[idx];
  const jitter = Math.floor(base * 0.2 * randomFn());
  return Math.min(MAX_DELAY_MS, base + jitter);
}

export function shouldReconnectForStatus(status) {
  if (status === 401 || status === 403 || status === 404) {
    return false;
  }
  return true;
}
