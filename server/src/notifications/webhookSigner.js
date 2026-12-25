import crypto from "node:crypto";

export function signWebhookPayload(rawBody, secret, timestampUnix = Math.floor(Date.now() / 1000)) {
  const input = `${timestampUnix}.${rawBody}`;
  const signature = crypto.createHmac("sha256", secret).update(input, "utf8").digest("hex");
  return {
    timestamp: String(timestampUnix),
    signature: `sha256=${signature}`
  };
}

export function verifyWebhookSignature(
  rawBody,
  secret,
  signatureHeader,
  timestampHeader,
  { toleranceSeconds = 300, nowUnix = Math.floor(Date.now() / 1000) } = {}
) {
  if (!secret || !signatureHeader || !timestampHeader) return false;
  const ts = Number(timestampHeader);
  if (!Number.isInteger(ts) || Math.abs(nowUnix - ts) > toleranceSeconds) {
    return false;
  }

  const expected = signWebhookPayload(rawBody, secret, ts).signature;
  const actualBuf = Buffer.from(String(signatureHeader), "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}
