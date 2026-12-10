import { z } from "zod";

/** Emails are case-insensitive: trimmed and lowercased before use. */
const emailInput = z.string().trim().toLowerCase().email();

export const registerSchema = z.object({
  username: z.string().min(3).max(30),
  email: emailInput,
  // Not trimmed: spaces are legal password characters, but a password made
  // only of whitespace is rejected.
  password: z
    .string()
    .min(6)
    .max(128)
    .refine((p) => p.trim().length > 0, "Password cannot be only whitespace"),
});

export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailInput,
  password: z.string().max(128),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const userSchema = z.object({
  id: z.string(),
  username: z.string(),
  email: z.string().email(),
});

export type User = z.infer<typeof userSchema>;

export const authResponseSchema = z.object({
  token: z.string(),
  user: userSchema,
});

export type AuthResponse = z.infer<typeof authResponseSchema>;
