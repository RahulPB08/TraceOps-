import { describe, it, expect, vi, afterEach } from "vitest";
import request from "supertest";
import * as dbConfig from "../../src/config/db.js";
import { createApp } from "../../src/app.js";
import { errorHandler } from "../../src/middlewares/errorHandler.js";

describe("GET /health", () => {
  const app = createApp();

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns 200 ok when database is connected", async () => {
    vi.spyOn(dbConfig, "getDatabaseStatus").mockReturnValue("connected");
    const res = await request(app).get("/health");

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe("ok");
    expect(res.body.data.service).toBe("traceops-server");
    expect(res.body.data.database).toBe("connected");
    expect(res.body.data).toHaveProperty("uptimeSeconds");
    expect(res.body.data).toHaveProperty("timestamp");
  });

  it("returns 503 degraded when database is disconnected", async () => {
    vi.spyOn(dbConfig, "getDatabaseStatus").mockReturnValue("disconnected");
    const res = await request(app).get("/health");

    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.data.status).toBe("degraded");
    expect(res.body.data.database).toBe("disconnected");
  });

  it("keeps /health outside the global dashboard rate limiter", async () => {
    const res = await request(app).get("/health");
    expect(res.headers["ratelimit-limit"]).toBeUndefined();
    expect(res.headers["ratelimit-remaining"]).toBeUndefined();
  });

  it("maps MongoDB connectivity errors to 503 DATABASE_UNAVAILABLE", () => {
    const dbErr = new Error("connect ECONNREFUSED 127.0.0.1:27017");
    dbErr.name = "MongooseServerSelectionError";

    const res = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn()
    };

    errorHandler(dbErr, { method: "GET", originalUrl: "/api/v1/projects" }, res, vi.fn());

    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json).toHaveBeenCalledWith({
      success: false,
      error: {
        code: "DATABASE_UNAVAILABLE",
        message: "Database is temporarily unavailable. Please try again later."
      }
    });
  });

  it("fails fast with 503 DATABASE_UNAVAILABLE on API routes when database is disconnected", async () => {
    vi.spyOn(dbConfig, "getDatabaseStatus").mockReturnValue("disconnected");
    const started = Date.now();
    const res = await request(app).post("/api/v1/auth/login").send({
      email: "user@example.com",
      password: "Password123!"
    });
    const elapsedMs = Date.now() - started;

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("DATABASE_UNAVAILABLE");
    expect(elapsedMs).toBeLessThan(1000);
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
