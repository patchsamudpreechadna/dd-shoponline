import { getUser } from "@netlify/identity";
import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/netlify-db";
import { storefront } from "../../db/schema.ts";
import { validateCatalog } from "../../public/catalog-contract.mjs";

const headers = { "Cache-Control": "no-store" };
const storeId = 1;
const maxBytes = 3_500_000;

export default async (request: Request) => {
  try {
    if (request.method === "GET") {
      const knownRevision = Number(request.headers.get("If-None-Match")?.match(/^"store-(\d{1,10})"$/)?.[1]);
      const comparableRevision = Number.isInteger(knownRevision) && knownRevision <= 2147483647 ? knownRevision : -1;
      const db = drizzle();
      const [current] = await db.select({
        revision: storefront.revision,
        catalog: sql`CASE WHEN ${storefront.revision} <> ${comparableRevision} THEN ${storefront.catalog} ELSE NULL END`,
      })
        .from(storefront).where(eq(storefront.id, storeId));
      const revision = current?.revision ?? 0;
      const responseHeaders = { ...headers, ETag: `"store-${revision}"` };
      if (revision === comparableRevision) return new Response(null, { status: 304, headers: responseHeaders });
      return Response.json(current ?? { revision, catalog: null }, { headers: responseHeaders });
    }
    if (request.method !== "PUT") return new Response(null, { status: 405, headers: { ...headers, Allow: "GET, PUT" } });
    if (request.headers.get("Origin") !== new URL(request.url).origin) return new Response(null, { status: 403, headers });
    const user = await getUser();
    if (!user?.roles?.includes("admin")) return new Response(null, { status: user ? 403 : 401, headers });

    const body = await request.text();
    if (Buffer.byteLength(body) > maxBytes) return new Response(null, { status: 413, headers });
    let revision: number;
    let catalog: ReturnType<typeof validateCatalog>;
    try {
      const parsed = JSON.parse(body);
      revision = parsed.revision;
      if (!Number.isInteger(revision) || revision < 0 || revision >= 2147483647) throw new TypeError();
      catalog = validateCatalog(parsed.catalog);
    } catch {
      return new Response(null, { status: 400, headers });
    }

    const db = drizzle();
    const [updated] = revision === 0
      ? await db.insert(storefront).values({ id: storeId, revision: 1, catalog }).onConflictDoNothing()
        .returning({ revision: storefront.revision })
      : await db.update(storefront).set({ revision: sql`${storefront.revision} + 1`, catalog })
        .where(and(eq(storefront.id, storeId), eq(storefront.revision, revision))).returning({ revision: storefront.revision });
    if (!updated) return new Response(null, { status: 409, headers });
    return Response.json(updated, { headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
};

export const config = { path: "/api/storefront" };
