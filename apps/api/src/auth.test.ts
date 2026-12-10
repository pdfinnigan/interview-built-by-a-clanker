import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import Fastify, { type FastifyInstance } from "fastify";
import jwt from "@fastify/jwt";
import { buildApp } from "./app.js";

type Method = "GET" | "POST" | "PUT" | "DELETE";

const PROTECTED_ROUTES: Array<{ method: Method; url: string; payload?: object }> = [
  { method: "GET", url: "/auth/me" },
  { method: "GET", url: "/cart" },
  { method: "POST", url: "/cart", payload: { personaId: "p-001", quantity: 1 } },
  { method: "PUT", url: "/cart/cart-1", payload: { quantity: 2 } },
  { method: "DELETE", url: "/cart/cart-1" },
  { method: "GET", url: "/favorites" },
  { method: "POST", url: "/favorites", payload: { personaId: "p-001" } },
  { method: "DELETE", url: "/favorites/p-001" },
  { method: "POST", url: "/checkout", payload: {} },
];

const PUBLIC_ROUTES = ["/health", "/personas", "/personas/p-001"];

let app: FastifyInstance;
let emailCounter = 0;

async function register(username = "tester", password = "secret1") {
  const email = `user${++emailCounter}@example.com`;
  const res = await app.inject({
    method: "POST",
    url: "/auth/register",
    payload: { username, email, password },
  });
  assert.equal(res.statusCode, 201);
  return { email, password, ...res.json() };
}

function bearer(token: string) {
  return { authorization: `Bearer ${token}` };
}

before(async () => {
  app = await buildApp({ logger: false });
  await app.ready();
});

after(() => app.close());

describe("protected routes reject requests without a valid token", () => {
  let forgedToken: string;

  before(async () => {
    const forger = Fastify();
    await forger.register(jwt, { secret: "not-the-real-secret" });
    await forger.ready();
    forgedToken = forger.jwt.sign({ id: "user-1", email: "user1@example.com" });
    await forger.close();
  });

  const badAuth: Array<[string, () => Record<string, string>]> = [
    ["no token", () => ({})],
    ["malformed token", () => bearer("not-a-jwt")],
    ["token signed with another secret", () => bearer(forgedToken)],
  ];

  for (const { method, url, payload } of PROTECTED_ROUTES) {
    for (const [label, headers] of badAuth) {
      test(`${method} ${url} — ${label} → 401`, async () => {
        const res = await app.inject({ method, url, payload, headers: headers() });
        assert.equal(res.statusCode, 401);
        assert.deepEqual(res.json(), { error: "Unauthorized" });
      });
    }
  }
});

describe("CORS lets the web app use every method the API exposes", () => {
  for (const method of ["GET", "POST", "PUT", "DELETE"]) {
    test(`preflight allows ${method} from the web origin`, async () => {
      const res = await app.inject({
        method: "OPTIONS",
        url: "/cart/cart-1",
        headers: {
          origin: "http://localhost:5173",
          "access-control-request-method": method,
          "access-control-request-headers": "authorization,content-type",
        },
      });
      assert.equal(res.statusCode, 204);
      const allowed = String(res.headers["access-control-allow-methods"]).split(/,\s*/);
      assert.ok(allowed.includes(method), `allowed: ${allowed.join(", ")}`);
    });
  }
});

describe("public routes stay public", () => {
  for (const url of PUBLIC_ROUTES) {
    test(`GET ${url} → 200 without a token`, async () => {
      const res = await app.inject({ method: "GET", url });
      assert.equal(res.statusCode, 200);
    });
  }
});

describe("register", () => {
  const valid = () => ({
    username: "newuser",
    email: `reg${++emailCounter}@example.com`,
    password: "secret1",
  });

  function registerWith(payload: object) {
    return app.inject({ method: "POST", url: "/auth/register", payload });
  }

  test("returns 201 with a working token and the user (no password data)", async () => {
    const input = valid();
    const res = await registerWith(input);
    assert.equal(res.statusCode, 201);
    const body = res.json();
    assert.deepEqual(Object.keys(body.user).sort(), ["email", "id", "username"]);
    assert.equal(body.user.username, input.username);
    assert.equal(body.user.email, input.email);
    assert.ok(!JSON.stringify(body).includes(input.password));

    const me = await app.inject({ method: "GET", url: "/auth/me", headers: bearer(body.token) });
    assert.equal(me.statusCode, 200);
    assert.equal(me.json().id, body.user.id);
  });

  test("each registration gets a distinct user id", async () => {
    const a = (await registerWith(valid())).json();
    const b = (await registerWith(valid())).json();
    assert.notEqual(a.user.id, b.user.id);
  });

  test("the new account can log in with the same password", async () => {
    const input = valid();
    await registerWith(input);
    const res = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: input.email, password: input.password },
    });
    assert.equal(res.statusCode, 200);
  });

  test("duplicate email → 409 and the original password still works", async () => {
    const input = valid();
    assert.equal((await registerWith(input)).statusCode, 201);

    const dup = await registerWith({ ...input, username: "someoneelse", password: "different1" });
    assert.equal(dup.statusCode, 409);
    assert.equal(dup.json().error, "Email already registered");

    const login = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: input.email, password: input.password },
    });
    assert.equal(login.statusCode, 200);
  });

  for (const [label, override] of [
    ["username under 3 chars", { username: "ab" }],
    ["username over 30 chars", { username: "a".repeat(31) }],
    ["invalid email", { email: "not-an-email" }],
    ["password under 6 chars", { password: "12345" }],
    ["missing password", { password: undefined }],
    ["whitespace-only password", { password: "      " }],
    ["password over 128 chars", { password: "a".repeat(129) }],
  ] as const) {
    test(`${label} → 400 and no account is created`, async () => {
      const input = { ...valid(), ...override };
      const res = await registerWith(input);
      assert.equal(res.statusCode, 400);
      assert.equal(res.json().token, undefined);

      if (typeof input.email === "string" && input.email.includes("@")) {
        const retry = await registerWith({ ...valid(), email: input.email });
        assert.equal(retry.statusCode, 201, "rejected registration must not reserve the email");
      }
    });
  }

  test("boundary lengths are accepted (3-char username, 6-char password)", async () => {
    const res = await registerWith({ ...valid(), username: "abc", password: "123456" });
    assert.equal(res.statusCode, 201);
  });

  test("passwords with surrounding spaces are kept exactly, not trimmed", async () => {
    const input = { ...valid(), password: "  secret  " };
    assert.equal((await registerWith(input)).statusCode, 201);
    const trimmed = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: input.email, password: "secret" },
    });
    assert.equal(trimmed.statusCode, 401);
    const exact = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: input.email, password: input.password },
    });
    assert.equal(exact.statusCode, 200);
  });
});

describe("login", () => {
  test("returns a token and the full user, including username", async () => {
    const { email, password } = await register("loginuser");
    const res = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email, password },
    });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.equal(typeof body.token, "string");
    assert.deepEqual(Object.keys(body.user).sort(), ["email", "id", "username"]);
    assert.equal(body.user.username, "loginuser");
    assert.equal(body.user.email, email);
  });

  test("login token unlocks protected routes", async () => {
    const { email, password } = await register();
    const login = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email, password },
    });
    const { token } = login.json();

    const me = await app.inject({ method: "GET", url: "/auth/me", headers: bearer(token) });
    assert.equal(me.statusCode, 200);
    assert.equal(me.json().email, email);

    const cart = await app.inject({ method: "GET", url: "/cart", headers: bearer(token) });
    assert.equal(cart.statusCode, 200);
  });

  test("wrong password → 401, no token", async () => {
    const { email } = await register();
    const res = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email, password: "wrong-password" },
    });
    assert.equal(res.statusCode, 401);
    assert.equal(res.json().token, undefined);
  });

  test("unknown email → 401", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "nobody@example.com", password: "secret1" },
    });
    assert.equal(res.statusCode, 401);
  });
});

describe("users can only touch their own data", () => {
  test("another user cannot see, update or delete your cart item", async () => {
    const alice = await register("alice");
    const bob = await register("bob");

    const added = await app.inject({
      method: "POST",
      url: "/cart",
      headers: bearer(alice.token),
      payload: { personaId: "p-001", quantity: 1 },
    });
    assert.equal(added.statusCode, 200);
    const itemId: string = added.json().items[0].id;

    const bobCart = await app.inject({ method: "GET", url: "/cart", headers: bearer(bob.token) });
    assert.equal(bobCart.json().items.length, 0);

    const bobUpdate = await app.inject({
      method: "PUT",
      url: `/cart/${itemId}`,
      headers: bearer(bob.token),
      payload: { quantity: 5 },
    });
    assert.equal(bobUpdate.statusCode, 404);

    const bobDelete = await app.inject({
      method: "DELETE",
      url: `/cart/${itemId}`,
      headers: bearer(bob.token),
    });
    assert.equal(bobDelete.statusCode, 404);

    const aliceCart = await app.inject({ method: "GET", url: "/cart", headers: bearer(alice.token) });
    assert.deepEqual(
      aliceCart.json().items.map((i: { id: string; quantity: number }) => [i.id, i.quantity]),
      [[itemId, 1]],
    );
  });

  test("favorites are per user", async () => {
    const alice = await register("alice");
    const bob = await register("bob");

    await app.inject({
      method: "POST",
      url: "/favorites",
      headers: bearer(alice.token),
      payload: { personaId: "p-002" },
    });

    const bobFavs = await app.inject({ method: "GET", url: "/favorites", headers: bearer(bob.token) });
    assert.deepEqual(bobFavs.json().favorites, []);
  });
});

describe("password storage", () => {
  test("stores a salted scrypt hash, never the password or a shared hash", async () => {
    const { db } = await import("./db.js");
    const a = await register("hasher1", "same-password");
    const b = await register("hasher2", "same-password");
    const hashA = db.users.getByEmail(a.email)!.passwordHash;
    const hashB = db.users.getByEmail(b.email)!.passwordHash;
    assert.match(hashA, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    assert.ok(!hashA.includes("same-password"));
    assert.notEqual(hashA, hashB, "same password must hash differently per user");
  });
});

describe("emails are case-insensitive", () => {
  test("registering the same email in different case → 409", async () => {
    const email = `Mixed${++emailCounter}@Example.com`;
    const first = await app.inject({
      method: "POST",
      url: "/auth/register",
      payload: { username: "mixed", email, password: "secret1" },
    });
    assert.equal(first.statusCode, 201);
    assert.equal(first.json().user.email, email.toLowerCase());
    const dup = await app.inject({
      method: "POST",
      url: "/auth/register",
      payload: { username: "mixed2", email: ` ${email.toUpperCase()} `, password: "secret1" },
    });
    assert.equal(dup.statusCode, 409);
  });

  test("login works regardless of email case", async () => {
    const { email, password } = await register("caselogin");
    const res = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: email.toUpperCase(), password },
    });
    assert.equal(res.statusCode, 200);
  });
});

describe("tokens", () => {
  test("user ids are random UUIDs, not a reusable counter", async () => {
    const { user } = await register("uuid");
    assert.match(user.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  test("tokens expire", async () => {
    const { token } = await register("expiry");
    const { exp, iat } = app.jwt.decode<{ exp: number; iat: number }>(token)!;
    assert.equal(exp - iat, 7 * 24 * 60 * 60);
  });

  test("a validly signed token for a user that doesn't exist → 401", async () => {
    const ghost = app.jwt.sign({ id: "no-such-user", email: "ghost@example.com" });
    for (const url of ["/auth/me", "/cart", "/favorites"]) {
      const res = await app.inject({ method: "GET", url, headers: bearer(ghost) });
      assert.equal(res.statusCode, 401, url);
    }
  });

  test("a token from another app instance (i.e. before a restart) → 401", async () => {
    const { token } = await register("restart");
    const restarted = await buildApp({ logger: false });
    try {
      const res = await restarted.inject({ method: "GET", url: "/auth/me", headers: bearer(token) });
      assert.equal(res.statusCode, 401);
    } finally {
      await restarted.close();
    }
  });
});
