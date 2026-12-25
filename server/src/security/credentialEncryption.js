import crypto from "node:crypto";
import { env } from "../config/env.js";

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const KEY_BYTES = 32;
const FORMAT_PREFIX = "v1";

/**
 * Resolves a 32-byte AES-256-GCM key from TRACEOPS_WEBHOOK_ENCRYPTION_KEY (64 hex chars or base64).
 * Production strictly requires an explicit key; dev/test fall back deterministically to SHA-256(JWT_SECRET)
 * so existing local environments keep readable ciphertext across restarts.
 */
export function resolveEncryptionKey({
  rawKey = env.TRACEOPS_WEBHOOK_ENCRYPTION_KEY,
  nodeEnv = env.NODE_ENV,
  fallbackSecret = env.JWT_SECRET
} = {}) {
  const trimmed = String(rawKey || "").trim();
  if (trimmed) {
    if (/^[0-9a-f]{64}$/i.test(trimmed)) {
      return Buffer.from(trimmed, "hex");
    }
    const base64Buf = Buffer.from(trimmed, "base64");
    if (base64Buf.length === KEY_BYTES) {
      return base64Buf;
    }
    throw new Error(
      "TRACEOPS_WEBHOOK_ENCRYPTION_KEY must be a 64-character hex string or 32-byte base64 value"
    );
  }

  if (nodeEnv === "production") {
    throw new Error("TRACEOPS_WEBHOOK_ENCRYPTION_KEY is required in production");
  }

  return crypto.createHash("sha256").update(`traceops-webhook-enc:${fallbackSecret}`).digest();
}

export function encryptSecret(plaintext, key = resolveEncryptionKey()) {
  if (!plaintext) return null;
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(String(plaintext), "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${FORMAT_PREFIX}:${iv.toString("hex")}:${authTag.toString("hex")}:${ciphertext.toString("hex")}`;
}

export function decryptSecret(encoded, key = resolveEncryptionKey()) {
  if (!encoded) return null;
  const parts = String(encoded).split(":");
  if (parts.length !== 4 || parts[0] !== FORMAT_PREFIX) {
    throw new Error("Unsupported encrypted credential format");
  }
  const iv = Buffer.from(parts[1], "hex");
  const authTag = Buffer.from(parts[2], "hex");
  const ciphertext = Buffer.from(parts[3], "hex");
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return plaintext.toString("utf8");
}

export function maskWebhookUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    const segments = parsed.pathname.split("/").filter(Boolean);
    const tail = segments.length > 0 ? segments[segments.length - 1] : "";
    const safeTail = tail.length > 4 ? `…${tail.slice(-4)}` : "••••";
    return `${parsed.protocol}//${parsed.host}/${safeTail}`;
  } catch {
    return "••••";
  }
}

export function redactWebhookUrl(text, rawUrl) {
  if (!text) return "";
  let safe = String(text);
  if (rawUrl) {
    safe = safe.split(rawUrl).join("[REDACTED_WEBHOOK_URL]");
  }
  return safe.replace(/https?:\/\/[^\s"'<>]+/gi, (match) => maskWebhookUrl(match));
}

export function generateSigningSecret() {
  return `whsec_${crypto.randomBytes(24).toString("hex")}`;
}
