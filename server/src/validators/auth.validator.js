import { z } from "zod";

const BCRYPT_MAX_PASSWORD_BYTES = 72;

export const registerSchema = z.object({
  name: z
    .string({ required_error: "Name is required" })
    .trim()
    .min(2, "Name must be at least 2 characters")
    .max(100, "Name must be at most 100 characters"),
  email: z
    .string({ required_error: "Email is required" })
    .trim()
    .toLowerCase()
    .email("Please provide a valid email address")
    .max(254, "Email is too long"),
  password: z
    .string({ required_error: "Password is required" })
    .min(8, "Password must be at least 8 characters")
    .max(128, "Password must be at most 128 characters")
    // bcrypt only hashes the first 72 bytes; longer input would be silently truncated.
    .refine((value) => Buffer.byteLength(value, "utf8") <= BCRYPT_MAX_PASSWORD_BYTES, {
      message: "Password must be at most 72 bytes"
    })
});

export const loginSchema = z.object({
  email: z
    .string({ required_error: "Email is required" })
    .trim()
    .toLowerCase()
    .email("Please provide a valid email address")
    .max(254, "Email is too long"),
  password: z
    .string({ required_error: "Password is required" })
    .min(1, "Password is required")
    .max(128, "Password is too long")
});
