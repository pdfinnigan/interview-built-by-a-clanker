import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance } from "fastify";
import type { Cart, Persona } from "@acme/shared";
import { buildApp } from "../app.js";
import { registerUser, bearer, type TestUser } from "../test-helpers.js";

let app: FastifyInstance;
const prices = new Map<string, number>();

before(async () => {
  app = await buildApp({ logger: false });
  await app.ready();
  const res = await app.inject({ method: "GET", url: "/personas" });
  for (const p of res.json() as Persona[]) prices.set(p.id, p.price);
});
after(() => app.close());

function add(user: TestUser, payload: object) {
  return app.inject({ method: "POST", url: "/cart", headers: bearer(user.token), payload });
}

function update(user: TestUser, itemId: string, payload: object) {
  return app.inject({ method: "PUT", url: `/cart/${itemId}`, headers: bearer(user.token), payload });
}

function remove(user: TestUser, itemId: string) {
  return app.inject({ method: "DELETE", url: `/cart/${itemId}`, headers: bearer(user.token) });
}

async function getCart(user: TestUser): Promise<Cart> {
  const res = await app.inject({ method: "GET", url: "/cart", headers: bearer(user.token) });
  assert.equal(res.statusCode, 200);
  return res.json();
}

/** Expected total in integer cents, computed from the seed prices. */
function expectedTotal(cart: Cart) {
  return cart.items.reduce((sum, i) => sum + prices.get(i.personaId)! * i.quantity, 0);
}

const quantities = (cart: Cart) =>
  cart.items.map((i) => [i.personaId, i.quantity] as const).sort();

describe("POST /cart", () => {
  test("adds an item and returns the updated cart", async () => {
    const user = await registerUser(app);
    const res = await add(user, { personaId: "p-001", quantity: 2 });
    assert.equal(res.statusCode, 200);
    const cart = res.json() as Cart;
    assert.deepEqual(quantities(cart), [["p-001", 2]]);
    assert.equal(cart.items[0].persona.id, "p-001");
    assert.equal(cart.total, prices.get("p-001")! * 2);
  });

  test("quantity defaults to 1", async () => {
    const user = await registerUser(app);
    const res = await add(user, { personaId: "p-001" });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(quantities(res.json()), [["p-001", 1]]);
  });

  test("adding the same persona again increases quantity instead of duplicating", async () => {
    const user = await registerUser(app);
    await add(user, { personaId: "p-001", quantity: 1 });
    const res = await add(user, { personaId: "p-001", quantity: 2 });
    const cart = res.json() as Cart;
    assert.equal(cart.items.length, 1);
    assert.deepEqual(quantities(cart), [["p-001", 3]]);
  });

  test("total is the sum of price × quantity, in integer cents", async () => {
    const user = await registerUser(app);
    await add(user, { personaId: "p-001", quantity: 3 });
    await add(user, { personaId: "p-002", quantity: 1 });
    const cart = await add(user, { personaId: "p-003", quantity: 2 }).then((r) => r.json() as Cart);
    assert.equal(cart.items.length, 3);
    assert.equal(cart.total, expectedTotal(cart));
    assert.ok(Number.isInteger(cart.total), `total should be integer cents, got ${cart.total}`);
  });

  test("unknown persona → 404 and nothing is added", async () => {
    const user = await registerUser(app);
    const res = await add(user, { personaId: "does-not-exist" });
    assert.equal(res.statusCode, 404);
    assert.deepEqual((await getCart(user)).items, []);
  });

  for (const [label, payload] of [
    ["missing personaId", { quantity: 1 }],
    ["quantity 0", { personaId: "p-001", quantity: 0 }],
    ["negative quantity", { personaId: "p-001", quantity: -1 }],
    ["fractional quantity", { personaId: "p-001", quantity: 1.5 }],
    ["quantity as a string", { personaId: "p-001", quantity: "2" }],
  ] as const) {
    test(`${label} → 400 and nothing is added`, async () => {
      const user = await registerUser(app);
      const res = await add(user, payload);
      assert.equal(res.statusCode, 400);
      assert.deepEqual((await getCart(user)).items, []);
    });
  }
});

describe("PUT /cart/:itemId", () => {
  test("owner can change the quantity; total follows", async () => {
    const user = await registerUser(app);
    const itemId = (await add(user, { personaId: "p-001" })).json().items[0].id;

    const res = await update(user, itemId, { quantity: 4 });
    assert.equal(res.statusCode, 200);
    const cart = res.json() as Cart;
    assert.deepEqual(quantities(cart), [["p-001", 4]]);
    assert.equal(cart.total, prices.get("p-001")! * 4);
  });

  test("updating one item leaves the others alone", async () => {
    const user = await registerUser(app);
    await add(user, { personaId: "p-001" });
    const cart = (await add(user, { personaId: "p-002", quantity: 2 })).json() as Cart;
    const p1 = cart.items.find((i) => i.personaId === "p-001")!.id;

    await update(user, p1, { quantity: 5 });
    assert.deepEqual(quantities(await getCart(user)), [["p-001", 5], ["p-002", 2]]);
  });

  test("unknown item → 404", async () => {
    const user = await registerUser(app);
    assert.equal((await update(user, "cart-does-not-exist", { quantity: 2 })).statusCode, 404);
  });

  for (const [label, payload] of [
    ["quantity 0", { quantity: 0 }],
    ["negative quantity", { quantity: -3 }],
    ["fractional quantity", { quantity: 2.5 }],
    ["missing quantity", {}],
  ] as const) {
    test(`${label} → 400 and quantity unchanged`, async () => {
      const user = await registerUser(app);
      const itemId = (await add(user, { personaId: "p-001", quantity: 2 })).json().items[0].id;

      const res = await update(user, itemId, payload);
      assert.equal(res.statusCode, 400);
      assert.deepEqual(quantities(await getCart(user)), [["p-001", 2]]);
    });
  }
});

describe("DELETE /cart/:itemId", () => {
  test("owner can remove an item; the rest stays", async () => {
    const user = await registerUser(app);
    await add(user, { personaId: "p-001" });
    const cart = (await add(user, { personaId: "p-002" })).json() as Cart;
    const p1 = cart.items.find((i) => i.personaId === "p-001")!.id;

    const res = await remove(user, p1);
    assert.equal(res.statusCode, 200);
    const after = res.json() as Cart;
    assert.deepEqual(quantities(after), [["p-002", 1]]);
    assert.equal(after.total, prices.get("p-002"));
  });

  test("removing the last item leaves an empty cart with total 0", async () => {
    const user = await registerUser(app);
    const itemId = (await add(user, { personaId: "p-001" })).json().items[0].id;
    const res = await remove(user, itemId);
    assert.deepEqual(res.json(), { items: [], total: 0 });
  });

  test("removing twice → second is 404", async () => {
    const user = await registerUser(app);
    const itemId = (await add(user, { personaId: "p-001" })).json().items[0].id;
    assert.equal((await remove(user, itemId)).statusCode, 200);
    assert.equal((await remove(user, itemId)).statusCode, 404);
  });

  test("unknown item → 404", async () => {
    const user = await registerUser(app);
    assert.equal((await remove(user, "cart-does-not-exist")).statusCode, 404);
  });
});

describe("cart quantity limit", () => {
  test("a single add over the limit → 400", async () => {
    const user = await registerUser(app);
    const res = await add(user, { personaId: "p-001", quantity: 100 });
    assert.equal(res.statusCode, 400);
    assert.equal((await getCart(user)).items.length, 0);
  });

  test("exactly the limit is accepted", async () => {
    const user = await registerUser(app);
    const res = await add(user, { personaId: "p-001", quantity: 99 });
    assert.equal(res.statusCode, 200);
    assert.equal((res.json() as Cart).items[0].quantity, 99);
  });

  test("repeated adds can't push a line past the limit; the cart is unchanged", async () => {
    const user = await registerUser(app);
    assert.equal((await add(user, { personaId: "p-001", quantity: 98 })).statusCode, 200);
    const over = await add(user, { personaId: "p-001", quantity: 2 });
    assert.equal(over.statusCode, 400);
    assert.match(over.json().error, /at most 99/);
    assert.equal((await getCart(user)).items[0].quantity, 98);
    assert.equal((await add(user, { personaId: "p-001", quantity: 1 })).statusCode, 200);
  });

  test("updating a line over the limit → 400", async () => {
    const user = await registerUser(app);
    const cart: Cart = (await add(user, { personaId: "p-001" })).json();
    const res = await update(user, cart.items[0].id, { quantity: 100 });
    assert.equal(res.statusCode, 400);
    assert.equal((await getCart(user)).items[0].quantity, 1);
  });
});
