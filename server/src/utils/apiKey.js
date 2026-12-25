import crypto from "node:crypto";

const API_KEY_PREFIX = "to_live_";
const API_KEY_RANDOM_BYTES = 24;
const DISPLAY_PREFIX_LENGTH = 12;

export function generateApiKey() {
  const randomPart = crypto.randomBytes(API_KEY_RANDOM_BYTES).toString("base64url");
  return `${API_KEY_PREFIX}${randomPart}`;
}

export function hashApiKey(rawKey) {
  return crypto.createHash("sha256").update(rawKey, "utf8").digest("hex");
}

export function getApiKeyPrefix(rawKey) {
  return rawKey.slice(0, DISPLAY_PREFIX_LENGTH);
}

export function verifyApiKeyHash(rawKey, storedHash) {
  if (typeof rawKey !== "string" || typeof storedHash !== "string" || !rawKey || !storedHash) {
    return false;
  }

  const candidateHash = hashApiKey(rawKey);
  const candidateBuf = Buffer.from(candidateHash, "hex");
  const storedBuf = Buffer.from(storedHash, "hex");

  if (candidateBuf.length !== storedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(candidateBuf, storedBuf);
}
