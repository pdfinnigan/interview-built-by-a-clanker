import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance } from "fastify";
import {
  authResponseSchema,
  cartSchema,
  favoriteChangeResponseSchema,
  favoritesResponseSchema,
  orderSchema,
  personaSchema,
  userSchema,
} from "@acme/shared";
import { buildApp } from "./app.js";
import { registerUser, bearer } from "./test-helpers.js";

// Every endpoint the web app calls must return exactly what its shared schema
// describes; the web client rejects anything else at runtime.

let app: FastifyInstance;
before(async () => {
  app = await buildApp({ logger: false });
  await app.ready();
});
after(() => app.close());

interface Schema {
  safeParse(data: unknown): { success: boolean; error?: { message: string } };
}

async function expectShape(
  schema: Schema,
  req: { method: "GET" | "POST" | "PUT" | "DELETE"; url: string; token?: string; payload?: object },
) {
  const res = await app.inject({
    method: req.method,
    url: req.url,
    headers: req.token ? bearer(req.token) : {},
    payload: req.payload,
  });
  assert.ok(res.statusCode < 300, `${req.method} ${req.url} → ${res.statusCode}: ${res.body}`);
  const result = schema.safeParse(res.json());
  assert.ok(result.success, `${req.method} ${req.url}: ${result.error?.message}`);
  return res.json();
}

test("every endpoint the web app calls matches its shared schema", async () => {
  const { token, user } = await registerUser(app);
  assert.ok(authResponseSchema.safeParse({ token, user }).success, "POST /auth/register");

  await expectShape(authResponseSchema, {
    method: "POST",
    url: "/auth/login",
    payload: { email: user.email, password: "secret1" },
  });
  await expectShape(userSchema, { method: "GET", url: "/auth/me", token });

  const personas = await expectShape(personaSchema.array(), { method: "GET", url: "/personas" });
  const personaId: string = personas[0].id;
  await expectShape(personaSchema, { method: "GET", url: `/personas/${personaId}` });

  await expectShape(favoriteChangeResponseSchema, {
    method: "POST",
    url: "/favorites",
    token,
    payload: { personaId },
  });
  await expectShape(favoritesResponseSchema, { method: "GET", url: "/favorites", token });
  await expectShape(favoriteChangeResponseSchema, {
    method: "DELETE",
    url: `/favorites/${personaId}`,
    token,
  });

  const cart = await expectShape(cartSchema, {
    method: "POST",
    url: "/cart",
    token,
    payload: { personaId, quantity: 1 },
  });
  const itemId: string = cart.items[0].id;
  await expectShape(cartSchema, { method: "GET", url: "/cart", token });
  await expectShape(cartSchema, { method: "PUT", url: `/cart/${itemId}`, token, payload: { quantity: 2 } });
  await expectShape(cartSchema, { method: "DELETE", url: `/cart/${itemId}`, token });

  await expectShape(cartSchema, { method: "POST", url: "/cart", token, payload: { personaId } });
  await expectShape(orderSchema, {
    method: "POST",
    url: "/checkout",
    token,
    payload: { name: "Jane Doe", email: "jane@example.com" },
  });
});
