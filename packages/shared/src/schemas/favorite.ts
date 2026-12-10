import { z } from "zod";
import { personaSchema } from "./persona.js";

export const addFavoriteSchema = z.object({
  personaId: z.string().min(1),
});

export type AddFavoriteInput = z.infer<typeof addFavoriteSchema>;

export const favoritesResponseSchema = z.object({
  favorites: z.array(personaSchema),
});

export type FavoritesResponse = z.infer<typeof favoritesResponseSchema>;

/** Body of a successful POST /favorites or DELETE /favorites/:personaId. */
export const favoriteChangeResponseSchema = z.object({
  success: z.literal(true),
});

export type FavoriteChangeResponse = z.infer<typeof favoriteChangeResponseSchema>;
