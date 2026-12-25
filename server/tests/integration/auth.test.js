import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { createApp } from "../../src/app.js";
import { User } from "../../src/models/User.js";
import { env } from "../../src/config/env.js";
import { connectTestDb, clearTestDb, disconnectTestDb } from "../helpers/testDb.js";

describe("Auth API integration", () => {
  const app = createApp();

  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  afterAll(async () => {
    await disconnectTestDb();
  });

  it("registers a new user, hashes password, and omits passwordHash in response", async () => {
    const res = await request(app).post("/api/v1/auth/register").send({
      name: "Alice Developer",
      email: "Alice@Example.com",
      password: "Password123!"
    });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.token).toBeTruthy();
    expect(res.body.data.user.email).toBe("alice@example.com");
    expect(res.body.data.user.passwordHash).toBeUndefined();

    const stored = await User.findOne({ email: "alice@example.com" }).select("+passwordHash");
    expect(stored).not.toBeNull();
    expect(stored.passwordHash).not.toBe("Password123!");
    expect(stored.passwordHash.startsWith("$2")).toBe(true);
  });

  it("rejects duplicate email registration with 409", async () => {
    await request(app).post("/api/v1/auth/register").send({
      name: "Alice",
      email: "alice@example.com",
      password: "Password123!"
    });

    const duplicate = await request(app).post("/api/v1/auth/register").send({
      name: "Alice Two",
      email: "ALICE@example.com",
      password: "Password456!"
    });

    expect(duplicate.status).toBe(409);
    expect(duplicate.body.success).toBe(false);
    expect(duplicate.body.error.code).toBe("EMAIL_ALREADY_EXISTS");
  });

  it("logs in with valid credentials and rejects invalid credentials", async () => {
    await request(app).post("/api/v1/auth/register").send({
      name: "Bob",
      email: "bob@example.com",
      password: "Password123!"
    });

    const success = await request(app).post("/api/v1/auth/login").send({
      email: "bob@example.com",
      password: "Password123!"
    });
    expect(success.status).toBe(200);
    expect(success.body.data.token).toBeTruthy();
    expect(success.body.data.user.passwordHash).toBeUndefined();

    const wrongPassword = await request(app).post("/api/v1/auth/login").send({
      email: "bob@example.com",
      password: "WrongPassword!"
    });
    expect(wrongPassword.status).toBe(401);
    expect(wrongPassword.body.error.code).toBe("INVALID_CREDENTIALS");

    const unknownUser = await request(app).post("/api/v1/auth/login").send({
      email: "nobody@example.com",
      password: "Password123!"
    });
    expect(unknownUser.status).toBe(401);
    expect(unknownUser.body.error.code).toBe("INVALID_CREDENTIALS");
  });

  it("returns current user on GET /api/v1/auth/me and rejects missing/invalid/expired tokens", async () => {
    const reg = await request(app).post("/api/v1/auth/register").send({
      name: "Carol",
      email: "carol@example.com",
      password: "Password123!"
    });
    const token = reg.body.data.token;
    const userId = reg.body.data.user.id;

    const ok = await request(app).get("/api/v1/auth/me").set("Authorization", `Bearer ${token}`);
    expect(ok.status).toBe(200);
    expect(ok.body.data.user.email).toBe("carol@example.com");

    const missing = await request(app).get("/api/v1/auth/me");
    expect(missing.status).toBe(401);

    const invalid = await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", "Bearer not-a-valid-jwt");
    expect(invalid.status).toBe(401);

    const expiredToken = jwt.sign({ sub: userId }, env.JWT_SECRET, { expiresIn: "-1s" });
    const expired = await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${expiredToken}`);
    expect(expired.status).toBe(401);
  });
});
