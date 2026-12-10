import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance } from "fastify";
import type { Persona } from "@acme/shared";
import { buildApp } from "../app.js";

let app: FastifyInstance;
let all: Persona[];

before(async () => {
  app = await buildApp({ logger: false });
  await app.ready();
  all = await list("");
  assert.ok(all.length > 0, "seed data should contain personas");
});
after(() => app.close());

async function list(query: string): Promise<Persona[]> {
  const res = await app.inject({ method: "GET", url: `/personas${query}` });
  assert.equal(res.statusCode, 200, res.body);
  return res.json();
}

const ids = (ps: Persona[]) => ps.map((p) => p.id).sort();

describe("GET /personas filters", () => {
  test("no filters returns every persona", async () => {
    assert.equal(all.length, 15);
  });

  test("q matches name, case-insensitively", async () => {
    assert.deepEqual((await list("?q=REX")).map((p) => p.name), ["Refactor Rex"]);
  });

  test("q matches capabilities and description too", async () => {
    const results = await list("?q=terraform");
    assert.ok(results.length > 0);
    for (const p of results) {
      const haystack = [p.name, p.tagline, p.description, ...p.capabilities].join(" ").toLowerCase();
      assert.ok(haystack.includes("terraform"), `${p.name} should mention terraform`);
    }
  });

  test("q with no match returns an empty list", async () => {
    assert.deepEqual(await list("?q=zzzz-no-match"), []);
  });

  test("specialty keeps only that specialty", async () => {
    const results = await list("?specialty=Security");
    assert.deepEqual(ids(results), ids(all.filter((p) => p.specialty === "Security")));
    assert.ok(results.length > 0);
  });

  test("tier keeps only that tier", async () => {
    const results = await list("?tier=Starter");
    assert.deepEqual(ids(results), ids(all.filter((p) => p.tier === "Starter")));
    assert.ok(results.length > 0);
  });

  test("minPrice keeps personas priced at or above it", async () => {
    const min = 6000;
    const results = await list(`?minPrice=${min}`);
    assert.deepEqual(ids(results), ids(all.filter((p) => p.price >= min)));
    assert.ok(results.length > 0 && results.length < all.length);
  });

  test("maxPrice keeps personas priced at or below it", async () => {
    const max = 5000;
    const results = await list(`?maxPrice=${max}`);
    assert.deepEqual(ids(results), ids(all.filter((p) => p.price <= max)));
    assert.ok(results.length > 0 && results.length < all.length);
  });

  test("minPrice and maxPrice together give a range", async () => {
    const results = await list("?minPrice=5000&maxPrice=7000");
    assert.deepEqual(ids(results), ids(all.filter((p) => p.price >= 5000 && p.price <= 7000)));
    assert.ok(results.length > 0);
  });

  test("filters combine (AND)", async () => {
    const results = await list("?specialty=Engineering&tier=Pro");
    assert.deepEqual(
      ids(results),
      ids(all.filter((p) => p.specialty === "Engineering" && p.tier === "Pro")),
    );
    assert.ok(results.length > 0);
  });
});

describe("GET /personas sorting", () => {
  const sorts: Array<[string, (a: Persona, b: Persona) => boolean]> = [
    ["price-asc", (a, b) => a.price <= b.price],
    ["price-desc", (a, b) => a.price >= b.price],
    ["rating-desc", (a, b) => a.rating >= b.rating],
    ["name-asc", (a, b) => a.name.localeCompare(b.name) <= 0],
  ];

  for (const [sort, inOrder] of sorts) {
    test(`sort=${sort}`, async () => {
      const results = await list(`?sort=${sort}`);
      assert.equal(results.length, all.length);
      for (let i = 1; i < results.length; i++) {
        assert.ok(inOrder(results[i - 1], results[i]), `${results[i - 1].name} before ${results[i].name}`);
      }
    });
  }

  test("sort applies after filtering", async () => {
    const results = await list("?tier=Pro&sort=price-asc");
    assert.ok(results.every((p) => p.tier === "Pro"));
    assert.deepEqual(results.map((p) => p.price), [...results.map((p) => p.price)].sort((a, b) => a - b));
  });
});

describe("GET /personas query validation", () => {
  async function status(query: string): Promise<number> {
    return (await app.inject({ method: "GET", url: `/personas${query}` })).statusCode;
  }

  test("minPrice > maxPrice → 400", async () => {
    assert.equal(await status("?minPrice=7000&maxPrice=5000"), 400);
  });

  test("minPrice == maxPrice is allowed", async () => {
    assert.equal(await status("?minPrice=5000&maxPrice=5000"), 200);
  });

  test("negative price → 400", async () => {
    assert.equal(await status("?minPrice=-1"), 400);
  });

  test("fractional cents → 400", async () => {
    assert.equal(await status("?maxPrice=49.5"), 400);
  });

  test("non-numeric price → 400", async () => {
    assert.equal(await status("?minPrice=abc"), 400);
  });

  test("unknown specialty → 400", async () => {
    assert.equal(await status("?specialty=Bogus"), 400);
  });

  test("unknown tier → 400", async () => {
    assert.equal(await status("?tier=Gold"), 400);
  });

  test("unknown sort → 400", async () => {
    assert.equal(await status("?sort=random"), 400);
  });
});

describe("GET /personas/:id", () => {
  test("returns the persona", async () => {
    const res = await app.inject({ method: "GET", url: "/personas/p-001" });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().name, "Refactor Rex");
  });

  test("unknown id → 404", async () => {
    const res = await app.inject({ method: "GET", url: "/personas/does-not-exist" });
    assert.equal(res.statusCode, 404);
  });
});
