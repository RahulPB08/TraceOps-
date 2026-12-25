import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { Project } from "../../src/models/Project.js";
import { hashApiKey } from "../../src/utils/apiKey.js";
import { connectTestDb, clearTestDb, disconnectTestDb } from "../helpers/testDb.js";

async function registerAndGetToken(app, name, email) {
  const res = await request(app).post("/api/v1/auth/register").send({
    name,
    email,
    password: "Password123!"
  });
  return res.body.data.token;
}

describe("Projects API integration", () => {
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

  it("requires authentication on all project routes", async () => {
    const res = await request(app).get("/api/v1/projects");
    expect(res.status).toBe(401);
  });

  it("creates a project, returns raw API key once, and stores only its hash", async () => {
    const token = await registerAndGetToken(app, "Owner", "owner@example.com");

    const createRes = await request(app)
      .post("/api/v1/projects")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Orders Service", description: "Checkout and order APIs" });

    expect(createRes.status).toBe(201);
    const { project, apiKey } = createRes.body.data;
    expect(apiKey.startsWith("to_live_")).toBe(true);
    expect(project.apiKeyPrefix).toBe(apiKey.slice(0, 12));
    expect(project.apiKeyHash).toBeUndefined();

    const stored = await Project.findById(project.id).select("+apiKeyHash");
    expect(stored.apiKeyHash).toBe(hashApiKey(apiKey));
    expect(stored.apiKeyHash).not.toBe(apiKey);

    const listRes = await request(app)
      .get("/api/v1/projects")
      .set("Authorization", `Bearer ${token}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.projects).toHaveLength(1);
    expect(listRes.body.data.projects[0].apiKey).toBeUndefined();
    expect(listRes.body.data.projects[0].apiKeyHash).toBeUndefined();
  });

  it("updates, rotates API key, and deletes a project owned by the user", async () => {
    const token = await registerAndGetToken(app, "Owner", "owner@example.com");

    const createRes = await request(app)
      .post("/api/v1/projects")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Inventory API" });
    const { project, apiKey: originalKey } = createRes.body.data;

    const patchRes = await request(app)
      .patch(`/api/v1/projects/${project.id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Inventory API v2", description: "Updated description" });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.project.name).toBe("Inventory API v2");
    expect(patchRes.body.data.project.description).toBe("Updated description");

    const rotateRes = await request(app)
      .post(`/api/v1/projects/${project.id}/rotate-key`)
      .set("Authorization", `Bearer ${token}`);
    expect(rotateRes.status).toBe(200);
    const rotatedKey = rotateRes.body.data.apiKey;
    expect(rotatedKey).not.toBe(originalKey);

    const stored = await Project.findById(project.id).select("+apiKeyHash");
    expect(stored.apiKeyHash).toBe(hashApiKey(rotatedKey));
    expect(stored.apiKeyHash).not.toBe(hashApiKey(originalKey));

    const deleteRes = await request(app)
      .delete(`/api/v1/projects/${project.id}`)
      .set("Authorization", `Bearer ${token}`);
    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body.data.deleted).toBe(true);

    const afterDelete = await request(app)
      .get(`/api/v1/projects/${project.id}`)
      .set("Authorization", `Bearer ${token}`);
    expect(afterDelete.status).toBe(404);
  });

  it("enforces strict cross-user project ownership isolation", async () => {
    const tokenA = await registerAndGetToken(app, "Alice", "alice@example.com");
    const tokenB = await registerAndGetToken(app, "Bob", "bob@example.com");

    const createRes = await request(app)
      .post("/api/v1/projects")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ name: "Alice Private App" });
    const projectId = createRes.body.data.project.id;

    const bobList = await request(app)
      .get("/api/v1/projects")
      .set("Authorization", `Bearer ${tokenB}`);
    expect(bobList.status).toBe(200);
    expect(bobList.body.data.projects).toHaveLength(0);

    const bobGet = await request(app)
      .get(`/api/v1/projects/${projectId}`)
      .set("Authorization", `Bearer ${tokenB}`);
    expect(bobGet.status).toBe(403);

    const bobPatch = await request(app)
      .patch(`/api/v1/projects/${projectId}`)
      .set("Authorization", `Bearer ${tokenB}`)
      .send({ name: "Hijacked" });
    expect(bobPatch.status).toBe(403);

    const bobRotate = await request(app)
      .post(`/api/v1/projects/${projectId}/rotate-key`)
      .set("Authorization", `Bearer ${tokenB}`);
    expect(bobRotate.status).toBe(403);

    const bobDelete = await request(app)
      .delete(`/api/v1/projects/${projectId}`)
      .set("Authorization", `Bearer ${tokenB}`);
    expect(bobDelete.status).toBe(403);
  });

  it("returns 400 for invalid project ID format", async () => {
    const token = await registerAndGetToken(app, "Alice", "alice@example.com");
    const res = await request(app)
      .get("/api/v1/projects/not-a-mongo-id")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });
});
