import { z } from "zod";
import { centsSchema } from "../money.js";

export const specialtySchema = z.enum([
  "Engineering",
  "Design",
  "Data",
  "Security",
  "DevOps",
  "Product",
]);
export const tierSchema = z.enum(["Starter", "Pro", "Enterprise"]);

export type PersonaSpecialty = z.infer<typeof specialtySchema>;
export type PersonaTier = z.infer<typeof tierSchema>;

export const PersonaSpecialty = specialtySchema.enum;
export const PersonaTier = tierSchema.enum;

export const personaSchema = z.object({
  id: z.string(),
  name: z.string(),
  tagline: z.string(),
  description: z.string(),
  avatarUrl: z.string(),
  specialty: specialtySchema,
  capabilities: z.array(z.string()),
  price: centsSchema,
  rating: z.number().min(1).max(5),
  reviewCount: z.number(),
  tier: tierSchema,
});

export type Persona = z.infer<typeof personaSchema>;

/** Query-string price in integer cents. */
const priceParam = z.coerce.number().pipe(centsSchema);

export const personaFilterSchema = z
  .object({
    q: z.string().optional(),
    specialty: specialtySchema.optional(),
    tier: tierSchema.optional(),
    minPrice: priceParam.optional(),
    maxPrice: priceParam.optional(),
    sort: z
      .enum(["price-asc", "price-desc", "rating-desc", "name-asc"])
      .optional(),
  })
  .refine(
    (f) =>
      f.minPrice === undefined ||
      f.maxPrice === undefined ||
      f.minPrice <= f.maxPrice,
    { message: "minPrice must not exceed maxPrice", path: ["maxPrice"] },
  );

export type PersonaFilter = z.infer<typeof personaFilterSchema>;
