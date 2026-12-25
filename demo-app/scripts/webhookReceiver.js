import http from "node:http";
import crypto from "node:crypto";

const PORT = Number(process.env.WEBHOOK_RECEIVER_PORT || 5055);
const SECRET = process.env.WEBHOOK_TEST_SECRET || "whsec_demo_local_only";
const seenEventIds = new Set();

function verifySignature(rawBody, signatureHeader, timestampHeader) {
  if (!SECRET) return true;
  if (!signatureHeader || !timestampHeader) return false;
  const ts = Number(timestampHeader);
  if (!Number.isInteger(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > 300) {
    return false;
  }
  const expected = `sha256=${crypto
    .createHmac("sha256", SECRET)
    .update(`${timestampHeader}.${rawBody}`, "utf8")
    .digest("hex")}`;
  const a = Buffer.from(signatureHeader, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const server = http.createServer((req, res) => {
  if (req.method !== "POST") {
    res.statusCode = 405;
    res.end("Method Not Allowed");
    return;
  }

  let body = "";
  req.on("data", (chunk) => {
    body += chunk;
  });
  req.on("end", () => {
    const valid = verifySignature(
      body,
      req.headers["x-traceops-signature"],
      req.headers["x-traceops-timestamp"]
    );
    if (!valid) {
      res.statusCode = 401;
      res.end(JSON.stringify({ error: "Invalid HMAC signature" }));
      return;
    }

    const event = JSON.parse(body);
    const duplicate = seenEventIds.has(event.eventId);
    seenEventIds.add(event.eventId);
    console.log(
      `[webhook-receiver] event=${event.eventType} id=${event.eventId} duplicate=${duplicate}`
    );

    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ accepted: true, duplicate }));
  });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[webhook-receiver] listening on http://127.0.0.1:${PORT}/webhook`);
});
