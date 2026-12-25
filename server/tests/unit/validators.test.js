import { describe, it, expect } from "vitest";
import { registerSchema, loginSchema } from "../../src/validators/auth.validator.js";
import {
  createProjectSchema,
  updateProjectSchema,
  projectIdParamSchema
} from "../../src/validators/project.validator.js";

describe("auth validators", () => {
  it("normalizes email and accepts valid registration payload", () => {
    const result = registerSchema.safeParse({
      name: "  Alice Dev  ",
      email: "  ALICE@Example.COM ",
      password: "strong-password-123"
    });

    expect(result.success).toBe(true);
    expect(result.data).toEqual({
      name: "Alice Dev",
      email: "alice@example.com",
      password: "strong-password-123"
    });
  });

  it("rejects short passwords and invalid emails", () => {
    const result = registerSchema.safeParse({
      name: "A",
      email: "not-an-email",
      password: "short"
    });
    expect(result.success).toBe(false);
  });

  it("rejects NoSQL operator objects in login credentials", () => {
    const result = loginSchema.safeParse({
      email: { $ne: "" },
      password: { $gt: "" }
    });
    expect(result.success).toBe(false);
  });
});

describe("project validators", () => {
  it("validates MongoDB ObjectId route params", () => {
    expect(projectIdParamSchema.safeParse({ projectId: "507f1f77bcf86cd799439011" }).success).toBe(
      true
    );
    expect(projectIdParamSchema.safeParse({ projectId: "invalid-id" }).success).toBe(false);
    expect(projectIdParamSchema.safeParse({ projectId: { $ne: null } }).success).toBe(false);
  });

  it("defaults description to empty string on create and rejects empty updates", () => {
    const created = createProjectSchema.safeParse({ name: "Orders API" });
    expect(created.success).toBe(true);
    expect(created.data.description).toBe("");

    const emptyUpdate = updateProjectSchema.safeParse({});
    expect(emptyUpdate.success).toBe(false);

    const validUpdate = updateProjectSchema.safeParse({ name: "Orders API v2" });
    expect(validUpdate.success).toBe(true);
  });
});
