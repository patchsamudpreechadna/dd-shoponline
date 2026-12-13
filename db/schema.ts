import { integer, jsonb, pgTable } from "drizzle-orm/pg-core";

export const storefront = pgTable("storefront", {
  id: integer().primaryKey(),
  revision: integer().notNull(),
  catalog: jsonb().notNull(),
});
