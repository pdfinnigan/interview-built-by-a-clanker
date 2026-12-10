import { test, expect, createUser, signIn, addToCart, addFavorite } from "./fixtures";

const heading = (page: import("@playwright/test").Page, name: string | RegExp) =>
  page.getByRole("heading", { name, exact: true });

test.describe("public pages render for everyone", () => {
  test("browse lists personas", async ({ page }) => {
    await page.goto("/");
    await expect(heading(page, "Discover Agentic Personas")).toBeVisible();
    await expect(page.getByText("Refactor Rex")).toBeVisible();
  });

  test("browse search narrows the list", async ({ page }) => {
    await page.goto("/");
    await page.getByPlaceholder(/Search personas/).fill("rex");
    await expect(page).toHaveURL(/q=rex/);
    await expect(page.getByText("Refactor Rex")).toBeVisible();
    await expect(page.getByText("Zero-Day Zara")).toHaveCount(0);
  });

  test("persona detail renders", async ({ page }) => {
    await page.goto("/personas/p-001");
    await expect(heading(page, "Refactor Rex")).toBeVisible();
    await expect(page.getByText("Capabilities")).toBeVisible();
  });

  test("unknown persona shows not-found state", async ({ page }) => {
    await page.goto("/personas/does-not-exist");
    await expect(heading(page, "Persona not found")).toBeVisible();
    await expect(page.getByRole("link", { name: "Back to browse" })).toBeVisible();
  });

  test("login page renders", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByPlaceholder("you@example.com")).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign In" })).toBeVisible();
  });

  test("register page renders", async ({ page }) => {
    await page.goto("/register");
    await expect(page.getByPlaceholder("Your username")).toBeVisible();
    await expect(page.getByRole("button", { name: "Create Account" })).toBeVisible();
  });

  test("unknown route shows Not Found", async ({ page }) => {
    await page.goto("/no-such-page");
    await expect(page.getByText("Not Found")).toBeVisible();
  });
});

test.describe("signed out: protected pages show a sign-in prompt, never their content", () => {
  const cases = [
    { path: "/cart", prompt: "Sign in to view your cart", hidden: "Your Cart" },
    { path: "/checkout", prompt: "Sign in to checkout", hidden: "Checkout" },
    { path: "/favorites", prompt: "Sign in to view favorites", hidden: "Your Favorites" },
  ];

  for (const { path, prompt, hidden } of cases) {
    test(`${path}`, async ({ page }) => {
      await page.goto(path);
      await expect(heading(page, prompt)).toBeVisible();
      await expect(page.getByRole("link", { name: "Go to sign in" })).toBeVisible();
      await expect(heading(page, hidden)).toHaveCount(0);
    });
  }

  test("checkout form is not rendered", async ({ page }) => {
    await page.goto("/checkout");
    await expect(heading(page, "Sign in to checkout")).toBeVisible();
    await expect(page.getByRole("button", { name: "Place Order" })).toHaveCount(0);
    await expect(page.getByPlaceholder("Jane Doe")).toHaveCount(0);
  });

  test("persona detail hides cart/favorite actions", async ({ page }) => {
    await page.goto("/personas/p-001");
    await expect(heading(page, "Refactor Rex")).toBeVisible();
    await expect(page.getByText("to add to cart or save as favorite")).toBeVisible();
    await expect(page.getByRole("button", { name: /Add to Cart/ })).toHaveCount(0);
  });

  test("nav offers sign in / sign up, not account links", async ({ page }) => {
    await page.goto("/");
    const nav = page.getByRole("navigation");
    await expect(nav.getByRole("link", { name: "Sign in" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Sign up" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Favorites" })).toHaveCount(0);
    await expect(nav.getByText("Sign out")).toHaveCount(0);
  });
});

test.describe("signed in: protected pages render their content", () => {
  test("nav shows the user and account links", async ({ page }) => {
    const user = await createUser();
    await signIn(page, user);
    await page.goto("/");
    const nav = page.getByRole("navigation");
    await expect(nav.getByText(user.username)).toBeVisible();
    await expect(nav.getByRole("link", { name: "Favorites" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Sign in" })).toHaveCount(0);
  });

  test("empty cart shows empty state", async ({ page }) => {
    await signIn(page, await createUser());
    await page.goto("/cart");
    await expect(heading(page, "Your cart is empty")).toBeVisible();
    await expect(heading(page, "Sign in to view your cart")).toHaveCount(0);
  });

  test("cart lists items", async ({ page }) => {
    const user = await createUser();
    await addToCart(user, "p-001");
    await signIn(page, user);
    await page.goto("/cart");
    await expect(heading(page, "Your Cart")).toBeVisible();
    await expect(page.getByText("Refactor Rex").first()).toBeVisible();
  });

  test("empty checkout shows nothing-to-checkout state", async ({ page }) => {
    await signIn(page, await createUser());
    await page.goto("/checkout");
    await expect(heading(page, "Nothing to checkout")).toBeVisible();
    await expect(page.getByRole("button", { name: "Place Order" })).toHaveCount(0);
  });

  test("checkout with items shows the order form", async ({ page }) => {
    const user = await createUser();
    await addToCart(user, "p-001");
    await signIn(page, user);
    await page.goto("/checkout");
    await expect(heading(page, "Checkout")).toBeVisible();
    await expect(page.getByPlaceholder("Jane Doe")).toBeVisible();
    await expect(page.getByRole("button", { name: "Place Order" })).toBeVisible();
  });

  test("favorites lists favorited personas", async ({ page }) => {
    const user = await createUser();
    await addFavorite(user, "p-001");
    await signIn(page, user);
    await page.goto("/favorites");
    await expect(heading(page, "Your Favorites")).toBeVisible();
    await expect(page.getByText("Refactor Rex")).toBeVisible();
  });

  test("persona detail shows cart/favorite actions", async ({ page }) => {
    await signIn(page, await createUser());
    await page.goto("/personas/p-001");
    await expect(page.getByRole("button", { name: "Add to Cart" })).toBeVisible();
    await expect(page.getByText("to add to cart or save as favorite")).toHaveCount(0);
  });

  test("favorites → persona detail does not crash (shared cache shape)", async ({ page }) => {
    const user = await createUser();
    await addFavorite(user, "p-001");
    await signIn(page, user);
    await page.goto("/favorites");
    await expect(page.getByText("Refactor Rex")).toBeVisible();
    await page.getByRole("link", { name: "Browse" }).click();
    await page.getByText("Zero-Day Zara").click();
    await expect(heading(page, "Zero-Day Zara")).toBeVisible();
  });
});

test.describe("session boundaries", () => {
  test("an invalid stored token is treated as signed out", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("auth_token", "not-a-real-token"));
    await page.goto("/cart");
    await expect(heading(page, "Sign in to view your cart")).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("auth_token"))).toBeNull();
  });

  test("signing out hides protected content and survives a reload", async ({ page }) => {
    const user = await createUser();
    await addToCart(user, "p-001");
    // Seed the token once (not on every navigation) so sign-out can clear it.
    await page.goto("/login");
    await page.evaluate((t) => localStorage.setItem("auth_token", t), user.token);
    await page.goto("/cart");
    await expect(heading(page, "Your Cart")).toBeVisible();

    await page.getByRole("navigation").getByText("Sign out").click();
    await page.goto("/cart");
    await expect(heading(page, "Sign in to view your cart")).toBeVisible();
    await page.reload();
    await expect(heading(page, "Sign in to view your cart")).toBeVisible();
  });

  test("signing in through the form unlocks protected pages", async ({ page }) => {
    const user = await createUser();
    await page.goto("/login");
    await page.getByPlaceholder("you@example.com").fill(user.email);
    await page.getByPlaceholder("Your password").fill("secret1");
    await page.getByRole("button", { name: "Sign In" }).click();
    await expect(page.getByRole("navigation").getByText(user.username)).toBeVisible();
    await page.goto("/favorites");
    await expect(heading(page, "Your Favorites")).toBeVisible();
  });
});
