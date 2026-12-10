import assert from "node:assert/strict";
import type { FastifyInstance } from "fastify";
import type { AuthResponse } from "@acme/shared";

let counter = 0;

export type TestUser = AuthResponse;

/** Registers a fresh user so each test starts with an empty cart and no favorites. */
export async function registerUser(app: FastifyInstance, username = "tester"): Promise<TestUser> {
  const res = await app.inject({
    method: "POST",
    url: "/auth/register",
    payload: { username, email: `user${++counter}-${process.pid}@example.com`, password: "secret1" },
  });
  assert.equal(res.statusCode, 201, res.body);
  return res.json();
}

export function bearer(token: string) {
  return { authorization: `Bearer ${token}` };
}
