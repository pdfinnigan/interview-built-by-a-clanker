import { z } from "zod";

/** Monetary amounts are always integer cents (USD). */
export const centsSchema = z.number().int().nonnegative();

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

/** Formats an integer cent amount as a dollar string, e.g. 4999 → "$49.99". */
export function formatCents(cents: number): string {
  return usd.format(cents / 100);
}
