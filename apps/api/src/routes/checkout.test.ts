import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance } from "fastify";
import type { Order, Persona } from "@acme/shared";
import { buildApp } from "../app.js";
import { registerUser, bearer, type TestUser } from "../test-helpers.js";

let app: FastifyInstance;
before(async () => {
  app = await buildApp({ logger: false });
  await app.ready();
});
after(() => app.close());

const customer = { name: "Jane Doe", email: "jane@example.com" };

async function addToCart(user: TestUser, personaId: string, quantity = 1) {
  const res = await app.inject({
    method: "POST",
    url: "/cart",
    headers: bearer(user.token),
    payload: { personaId, quantity },
  });
  assert.equal(res.statusCode, 200, res.body);
}

function checkout(user: TestUser, payload: object = customer) {
  return app.inject({ method: "POST", url: "/checkout", headers: bearer(user.token), payload });
}

async function getCart(user: TestUser) {
  const res = await app.inject({ method: "GET", url: "/cart", headers: bearer(user.token) });
  return res.json() as { items: unknown[]; total: number };
}

async function price(id: string): Promise<number> {
  const res = await app.inject({ method: "GET", url: `/personas/${id}` });
  return (res.json() as Persona).price;
}

describe("POST /checkout", () => {
  test("creates an order from the cart with the right items and total", async () => {
    const user = await registerUser(app);
    await addToCart(user, "p-001", 2);
    await addToCart(user, "p-002", 1);

    const res = await checkout(user);
    assert.equal(res.statusCode, 201, res.body);
    const order = res.json() as Order;

    assert.match(order.id, /\S/);
    assert.equal(order.userId, user.user.id);
    assert.equal(order.customerName, customer.name);
    assert.equal(order.customerEmail, customer.email);
    assert.ok(!Number.isNaN(Date.parse(order.createdAt)));
    assert.deepEqual(
      order.items.map((i) => [i.personaId, i.quantity]).sort(),
      [["p-001", 2], ["p-002", 1]],
    );
    assert.equal(order.total, (await price("p-001")) * 2 + (await price("p-002")));
    assert.ok(Number.isInteger(order.total), `total should be integer cents, got ${order.total}`);
  });

  test("empties the cart after a successful order", async () => {
    const user = await registerUser(app);
    await addToCart(user, "p-003");

    assert.equal((await checkout(user)).statusCode, 201);

    const cart = await getCart(user);
    assert.deepEqual(cart.items, []);
    assert.equal(cart.total, 0);
  });

  test("the same cart cannot be checked out twice", async () => {
    const user = await registerUser(app);
    await addToCart(user, "p-003");

    assert.equal((await checkout(user)).statusCode, 201);
    const second = await checkout(user);
    assert.equal(second.statusCode, 400);
    assert.equal(second.json().error, "Cart is empty");
  });

  test("only the buyer's cart is emptied", async () => {
    const buyer = await registerUser(app);
    const other = await registerUser(app);
    await addToCart(buyer, "p-001");
    await addToCart(other, "p-002");

    assert.equal((await checkout(buyer)).statusCode, 201);

    const otherCart = await getCart(other);
    assert.equal(otherCart.items.length, 1);
  });

  test("empty cart → 400", async () => {
    const user = await registerUser(app);
    const res = await checkout(user);
    assert.equal(res.statusCode, 400);
    assert.equal(res.json().error, "Cart is empty");
  });

  for (const [label, payload] of [
    ["missing name", { email: "jane@example.com" }],
    ["empty name", { name: "", email: "jane@example.com" }],
    ["invalid email", { name: "Jane", email: "not-an-email" }],
    ["missing body", {}],
  ] as const) {
    test(`${label} → 400 and the cart is left alone`, async () => {
      const user = await registerUser(app);
      await addToCart(user, "p-001");

      const res = await checkout(user, payload);
      assert.equal(res.statusCode, 400);
      assert.equal((await getCart(user)).items.length, 1);
    });
  }
});
