import { test as base, expect, type Page } from "@playwright/test";

export const API = "http://localhost:3001";

let userCounter = 0;

export interface TestUser {
  username: string;
  email: string;
  token: string;
}

async function apiCall<T>(path: string, init: RequestInit & { token?: string } = {}): Promise<T> {
  const { token, ...rest } = init;
  const res = await fetch(`${API}${path}`, {
    ...rest,
    headers: {
      ...(rest.body ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
  });
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${path} → ${res.status} ${await res.text()}`);
  return res.json() as Promise<T>;
}

/** Registers a brand-new user so every test starts with an empty cart and no favorites. */
export async function createUser(): Promise<TestUser> {
  const id = `${Date.now()}-${process.pid}-${++userCounter}`;
  const username = `e2e${userCounter}${process.pid}`.slice(0, 30);
  const email = `e2e-${id}@example.com`;
  const { token } = await apiCall<{ token: string }>("/auth/register", {
    method: "POST",
    body: JSON.stringify({ username, email, password: "secret1" }),
  });
  return { username, email, token };
}

export function addToCart(user: TestUser, personaId: string) {
  return apiCall("/cart", {
    method: "POST",
    token: user.token,
    body: JSON.stringify({ personaId, quantity: 1 }),
  });
}

export function addFavorite(user: TestUser, personaId: string) {
  return apiCall("/favorites", {
    method: "POST",
    token: user.token,
    body: JSON.stringify({ personaId }),
  });
}

/** Signs the browser in the same way the app does: a token in localStorage. */
export async function signIn(page: Page, user: TestUser) {
  await page.addInitScript((token) => localStorage.setItem("auth_token", token), user.token);
}

/**
 * Every test fails if the page throws an uncaught error or the API answers
 * with a 5xx — a page that "renders" over a crash should not pass.
 */
export const test = base.extend<{ failOnErrors: void }>({
  failOnErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(`Uncaught: ${e.message}`));
      page.on("response", (r) => {
        if (r.url().startsWith(API) && r.status() >= 500) {
          errors.push(`API ${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`);
        }
      });
      await use();
      expect(errors, "page errors / API 5xx during test").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
