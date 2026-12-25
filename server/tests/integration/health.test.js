import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app.js";

describe("GET /health", () => {
  const app = createApp();

  it("returns service health metadata with standard success envelope", async () => {
    const res = await request(app).get("/health");

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe("ok");
    expect(res.body.data.service).toBe("traceops-server");
    expect(res.body.data).toHaveProperty("database");
    expect(res.body.data).toHaveProperty("uptimeSeconds");
    expect(res.body.data).toHaveProperty("timestamp");
  });

  it("returns 404 envelope for unknown routes", async () => {
    const res = await request(app).get("/api/v1/does-not-exist");

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      success: false,
      error: {
        code: "NOT_FOUND",
        message: "Route GET /api/v1/does-not-exist not found"
      }
    });
  });

  it("sets security headers via Helmet and hides X-Powered-By", async () => {
    const res = await request(app).get("/health");

    expect(res.headers["x-powered-by"]).toBeUndefined();
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("exposes distinct /health/live and /health/ready endpoints", async () => {
    const liveRes = await request(app).get("/health/live");
    expect(liveRes.status).toBe(200);
    expect(liveRes.body.data.status).toBe("alive");

    const readyRes = await request(app).get("/health/ready");
    expect([200, 503]).toContain(readyRes.status);
    expect(readyRes.body.data).toHaveProperty("database");
    expect(readyRes.body.data).toHaveProperty("status");
  });
});
