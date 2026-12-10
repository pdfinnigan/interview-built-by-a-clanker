import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance } from "fastify";
import type { Persona } from "@acme/shared";
import { buildApp } from "../app.js";
import { registerUser, bearer, type TestUser } from "../test-helpers.js";

let app: FastifyInstance;
before(async () => {
  app = await buildApp({ logger: false });
  await app.ready();
});
after(() => app.close());

function favorite(user: TestUser, personaId: string) {
  return app.inject({
    method: "POST",
    url: "/favorites",
    headers: bearer(user.token),
    payload: { personaId },
  });
}

function unfavorite(user: TestUser, personaId: string) {
  return app.inject({ method: "DELETE", url: `/favorites/${personaId}`, headers: bearer(user.token) });
}

async function favoriteIds(user: TestUser): Promise<string[]> {
  const res = await app.inject({ method: "GET", url: "/favorites", headers: bearer(user.token) });
  assert.equal(res.statusCode, 200);
  return (res.json().favorites as Persona[]).map((p) => p.id).sort();
}

describe("POST /favorites", () => {
  test("adds a favorite; GET returns the full persona", async () => {
    const user = await registerUser(app);
    const res = await favorite(user, "p-001");
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), { success: true });

    const list = await app.inject({ method: "GET", url: "/favorites", headers: bearer(user.token) });
    const [persona] = list.json().favorites as Persona[];
    assert.equal(persona.id, "p-001");
    assert.equal(persona.name, "Refactor Rex");
  });

  test("favoriting the same persona twice keeps a single entry", async () => {
    const user = await registerUser(app);
    assert.equal((await favorite(user, "p-001")).statusCode, 200);
    assert.equal((await favorite(user, "p-001")).statusCode, 200);
    assert.deepEqual(await favoriteIds(user), ["p-001"]);
  });

  test("multiple favorites are all kept", async () => {
    const user = await registerUser(app);
    for (const id of ["p-003", "p-001", "p-002"]) await favorite(user, id);
    assert.deepEqual(await favoriteIds(user), ["p-001", "p-002", "p-003"]);
  });

  test("missing personaId → 400", async () => {
    const user = await registerUser(app);
    const res = await app.inject({
      method: "POST",
      url: "/favorites",
      headers: bearer(user.token),
      payload: {},
    });
    assert.equal(res.statusCode, 400);
    assert.deepEqual(await favoriteIds(user), []);
  });

  test("empty personaId → 400", async () => {
    const user = await registerUser(app);
    const res = await app.inject({
      method: "POST",
      url: "/favorites",
      headers: bearer(user.token),
      payload: { personaId: "" },
    });
    assert.equal(res.statusCode, 400);
    assert.deepEqual(await favoriteIds(user), []);
  });

  test("unknown persona → 404 and nothing is saved", async () => {
    const user = await registerUser(app);
    assert.equal((await favorite(user, "does-not-exist")).statusCode, 404);
    assert.deepEqual(await favoriteIds(user), []);
  });
});

describe("DELETE /favorites/:personaId", () => {
  test("removes only that favorite", async () => {
    const user = await registerUser(app);
    await favorite(user, "p-001");
    await favorite(user, "p-002");

    const res = await unfavorite(user, "p-001");
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), { success: true });
    assert.deepEqual(await favoriteIds(user), ["p-002"]);
  });

  test("removing something that isn't a favorite → 404", async () => {
    const user = await registerUser(app);
    await favorite(user, "p-001");

    const res = await unfavorite(user, "p-002");
    assert.equal(res.statusCode, 404);
    assert.deepEqual(await favoriteIds(user), ["p-001"]);
  });

  test("a user with no favorites gets 404", async () => {
    const user = await registerUser(app);
    assert.equal((await unfavorite(user, "p-001")).statusCode, 404);
  });

  test("removing twice → second is 404", async () => {
    const user = await registerUser(app);
    await favorite(user, "p-001");
    assert.equal((await unfavorite(user, "p-001")).statusCode, 200);
    assert.equal((await unfavorite(user, "p-001")).statusCode, 404);
  });

  test("cannot remove another user's favorite", async () => {
    const alice = await registerUser(app);
    const bob = await registerUser(app);
    await favorite(alice, "p-001");

    assert.equal((await unfavorite(bob, "p-001")).statusCode, 404);
    assert.deepEqual(await favoriteIds(alice), ["p-001"]);
  });

  test("works without a content-type header (as browsers send DELETE)", async () => {
    const user = await registerUser(app);
    await favorite(user, "p-001");
    const res = await app.inject({
      method: "DELETE",
      url: "/favorites/p-001",
      headers: bearer(user.token),
    });
    assert.equal(res.statusCode, 200);
  });

  test("a removed favorite can be added again", async () => {
    const user = await registerUser(app);
    await favorite(user, "p-001");
    await unfavorite(user, "p-001");
    assert.equal((await favorite(user, "p-001")).statusCode, 200);
    assert.deepEqual(await favoriteIds(user), ["p-001"]);
  });
});
