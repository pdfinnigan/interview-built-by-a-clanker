import type { Page } from "@playwright/test";
import { test, expect, API } from "./fixtures";

interface Persona {
  id: string;
  name: string;
  price: number; // integer cents
}

let all: Persona[] = [];

test.beforeAll(async () => {
  all = await (await fetch(`${API}/personas`)).json();
});

const cardNames = (page: Page) => page.locator('a[href^="/personas/"] h3');

function namesWhere(pred: (p: Persona) => boolean) {
  return all.filter(pred).map((p) => p.name).sort();
}

async function expectCards(page: Page, expected: string[]) {
  expect(expected.length, "test setup: expected list should not be empty").toBeGreaterThan(0);
  await expect(cardNames(page)).toHaveCount(expected.length);
  expect((await cardNames(page).allTextContents()).map((s) => s.trim()).sort()).toEqual(expected);
}

/** Types a dollar amount, commits with Enter, and returns the /personas API request it triggers. */
async function setPrice(page: Page, label: "Min price" | "Max price", dollars: string) {
  const request = page.waitForRequest((r) => r.url().startsWith(`${API}/personas?`));
  const input = page.getByLabel(label);
  await input.fill(dollars);
  await input.press("Enter");
  return new URL((await request).url());
}

test.describe("browse price filter (dollars in the UI, cents on the wire)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await expect(cardNames(page)).toHaveCount(all.length);
  });

  test("min price in dollars is sent as cents and filters the list", async ({ page }) => {
    const url = await setPrice(page, "Min price", "60");

    expect(url.searchParams.get("minPrice")).toBe("6000");
    await expect(page).toHaveURL(/minPrice=6000/);
    await expect(page.getByLabel("Min price")).toHaveValue("60.00");
    await expectCards(page, namesWhere((p) => p.price >= 6000));
  });

  test("max price in dollars is sent as cents and filters the list", async ({ page }) => {
    const url = await setPrice(page, "Max price", "40");

    expect(url.searchParams.get("maxPrice")).toBe("4000");
    await expectCards(page, namesWhere((p) => p.price <= 4000));
  });

  test("dollars and cents convert exactly (boundary is inclusive)", async ({ page }) => {
    const url = await setPrice(page, "Min price", "49.99");

    expect(url.searchParams.get("minPrice")).toBe("4999");
    await expect(page.getByLabel("Min price")).toHaveValue("49.99");
    const expected = namesWhere((p) => p.price >= 4999);
    expect(expected).toContain("Refactor Rex"); // priced at exactly $49.99
    await expectCards(page, expected);
  });

  test("pasting a formatted amount keeps only the number", async ({ page }) => {
    const url = await setPrice(page, "Max price", "$1,000.5");
    expect(url.searchParams.get("maxPrice")).toBe("100050");
    await expect(page.getByLabel("Max price")).toHaveValue("1000.50");
  });

  test("min and max together give a range", async ({ page }) => {
    await setPrice(page, "Min price", "50");
    const url = await setPrice(page, "Max price", "70");

    expect(url.searchParams.get("minPrice")).toBe("5000");
    expect(url.searchParams.get("maxPrice")).toBe("7000");
    await expectCards(page, namesWhere((p) => p.price >= 5000 && p.price <= 7000));
  });

  test("price combines with other filters", async ({ page }) => {
    await page.getByRole("button", { name: "Engineering" }).click();
    await setPrice(page, "Min price", "50");
    await expect(page).toHaveURL(/specialty=Engineering/);
    const engineering = await (await fetch(`${API}/personas?specialty=Engineering`)).json();
    await expectCards(
      page,
      (engineering as Persona[]).filter((p) => p.price >= 5000).map((p) => p.name).sort(),
    );
  });

  test("typing letters and symbols does nothing — only digits appear", async ({ page }) => {
    const input = page.getByLabel("Min price");
    await input.pressSequentially("abc-+e$,!");
    await expect(input).toHaveValue("");

    await input.pressSequentially("6x0y");
    await expect(input).toHaveValue("60");
    await input.press("Enter");
    await expect(page).toHaveURL(/minPrice=6000/);
  });

  test("only one decimal point and two decimal places can be typed", async ({ page }) => {
    const input = page.getByLabel("Min price");
    await input.pressSequentially("12.3.456");
    await expect(input).toHaveValue("12.34");
  });

  test("a lone decimal point is not a price", async ({ page }) => {
    const input = page.getByLabel("Min price");
    await input.pressSequentially(".");
    await input.press("Enter");

    await expect(input).toHaveValue("");
    await expect(page).not.toHaveURL(/minPrice/);
    await expect(cardNames(page)).toHaveCount(all.length);
  });

  test("cents-only input like .5 means $0.50", async ({ page }) => {
    const url = await setPrice(page, "Min price", ".5");
    expect(url.searchParams.get("minPrice")).toBe("50");
    await expect(page.getByLabel("Min price")).toHaveValue("0.50");
  });

  test("the mobile keypad is numeric", async ({ page }) => {
    await expect(page.getByLabel("Min price")).toHaveAttribute("inputmode", "decimal");
    await expect(page.getByLabel("Max price")).toHaveAttribute("inputmode", "decimal");
  });

  test("clearing the box removes the filter", async ({ page }) => {
    await setPrice(page, "Min price", "60");
    await expect(cardNames(page)).not.toHaveCount(all.length);

    const input = page.getByLabel("Min price");
    await input.fill("");
    await input.press("Enter");

    await expect(page).not.toHaveURL(/minPrice/);
    await expect(cardNames(page)).toHaveCount(all.length);
  });

  test("committing on blur works as well as Enter", async ({ page }) => {
    const request = page.waitForRequest((r) => r.url().includes("maxPrice=5000"));
    await page.getByLabel("Max price").fill("50");
    await page.getByRole("heading", { name: "Discover Agentic Personas" }).click();
    await request;
    await expectCards(page, namesWhere((p) => p.price <= 5000));
  });

  test("$0 max is honoured, not treated as 'no filter'", async ({ page }) => {
    const url = await setPrice(page, "Max price", "0");
    expect(url.searchParams.get("maxPrice")).toBe("0");
    await expect(page.getByText("No personas found matching your criteria.")).toBeVisible();
  });
});

test.describe("price filter from the URL", () => {
  test("a shared link with cents shows dollars in the inputs and filters", async ({ page }) => {
    await page.goto("/?minPrice=5000&maxPrice=7000");
    await expect(page.getByLabel("Min price")).toHaveValue("50.00");
    await expect(page.getByLabel("Max price")).toHaveValue("70.00");
    await expectCards(page, namesWhere((p) => p.price >= 5000 && p.price <= 7000));
  });

  test("Clear filters resets the price inputs", async ({ page }) => {
    await page.goto("/?maxPrice=0");
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(page.getByLabel("Max price")).toHaveValue("");
    await expect(cardNames(page)).toHaveCount(all.length);
  });

  test("a malformed price in the URL is ignored", async ({ page }) => {
    await page.goto("/?minPrice=abc");
    await expect(page.getByLabel("Min price")).toHaveValue("");
    await expect(cardNames(page)).toHaveCount(all.length);
  });
  test("an inverted range in the URL drops the max price", async ({ page }) => {
    await page.goto("/?minPrice=7000&maxPrice=5000");
    await expect(page.getByLabel("Min price")).toHaveValue("70.00");
    await expect(page.getByLabel("Max price")).toHaveValue("");
    await expectCards(page, namesWhere((p) => p.price >= 7000));
  });

  test("an unknown specialty in the URL is ignored", async ({ page }) => {
    await page.goto("/?specialty=Bogus");
    await expect(cardNames(page)).toHaveCount(all.length);
  });
});

test.describe("price range validation in the filter panel", () => {
  test("a max below the min is rejected with a message and not applied", async ({ page }) => {
    await page.goto("/?minPrice=6000");
    await expect(page.getByLabel("Min price")).toHaveValue("60.00");

    const input = page.getByLabel("Max price");
    await input.fill("40");
    await input.press("Enter");

    await expect(page.getByRole("alert")).toHaveText("minPrice must not exceed maxPrice");
    await expect(input).toHaveValue("");
    await expect(page).not.toHaveURL(/maxPrice/);
    await expectCards(page, namesWhere((p) => p.price >= 6000));
  });

  test("an equal min and max is allowed", async ({ page }) => {
    await page.goto("/?minPrice=4999");
    const url = await setPrice(page, "Max price", "49.99");
    expect(url.searchParams.get("maxPrice")).toBe("4999");
    await expect(page.getByRole("alert")).toHaveCount(0);
  });
});
