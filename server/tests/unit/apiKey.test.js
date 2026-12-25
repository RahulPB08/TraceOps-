import { describe, it, expect } from "vitest";
import {
  generateApiKey,
  hashApiKey,
  getApiKeyPrefix,
  verifyApiKeyHash
} from "../../src/utils/apiKey.js";

describe("apiKey utilities", () => {
  it("generates unique prefixed cryptographically random API keys", () => {
    const keyA = generateApiKey();
    const keyB = generateApiKey();

    expect(keyA.startsWith("to_live_")).toBe(true);
    expect(keyB.startsWith("to_live_")).toBe(true);
    expect(keyA).not.toBe(keyB);
    expect(keyA.length).toBeGreaterThan(20);
  });

  it("hashes deterministically and verifies using constant-time comparison", () => {
    const rawKey = generateApiKey();
    const hash = hashApiKey(rawKey);

    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).toBe(hashApiKey(rawKey));
    expect(hash).not.toBe(rawKey);
    expect(verifyApiKeyHash(rawKey, hash)).toBe(true);
    expect(verifyApiKeyHash(`${rawKey}x`, hash)).toBe(false);
    expect(verifyApiKeyHash("", hash)).toBe(false);
    expect(verifyApiKeyHash(rawKey, "short")).toBe(false);
  });

  it("extracts a safe display prefix without revealing the full key", () => {
    const rawKey = generateApiKey();
    const prefix = getApiKeyPrefix(rawKey);

    expect(prefix).toBe(rawKey.slice(0, 12));
    expect(prefix.length).toBeLessThan(rawKey.length);
  });
});
