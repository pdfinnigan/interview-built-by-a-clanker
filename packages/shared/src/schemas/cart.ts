import { z } from "zod";
import { personaSchema } from "./persona.js";
import { centsSchema } from "../money.js";

/** Most units of a single persona one cart line may hold. */
export const MAX_CART_QUANTITY = 99;
const quantity = z.number().int().min(1).max(MAX_CART_QUANTITY);

export const cartItemSchema = z.object({
  id: z.string(),
  personaId: z.string(),
  persona: personaSchema,
  quantity,
});

export type CartItem = z.infer<typeof cartItemSchema>;

export const addToCartSchema = z.object({
  personaId: z.string(),
  quantity: quantity.default(1),
});

export type AddToCartInput = z.infer<typeof addToCartSchema>;

export const updateCartItemSchema = z.object({
  quantity,
});

export type UpdateCartItemInput = z.infer<typeof updateCartItemSchema>;

export const cartSchema = z.object({
  items: z.array(cartItemSchema),
  total: centsSchema,
});

export type Cart = z.infer<typeof cartSchema>;
