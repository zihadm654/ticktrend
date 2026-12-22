import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { brands, collections, products, staticPages } from "@/db/schema";

/** Fast existence checks for src/proxy.ts: missing resources get a real 404. */

export async function productExists(slug: string) {
  const rows = await db
    .select({ id: products.id })
    .from(products)
    .where(and(eq(products.slug, slug), eq(products.isActive, true)))
    .limit(1);
  return rows.length > 0;
}

export async function brandExists(slug: string) {
  const rows = await db
    .select({ id: brands.id })
    .from(brands)
    .where(eq(brands.slug, slug))
    .limit(1);
  return rows.length > 0;
}

export async function collectionExists(slug: string) {
  const rows = await db
    .select({ id: collections.id })
    .from(collections)
    .where(and(eq(collections.slug, slug), eq(collections.isActive, true)))
    .limit(1);
  return rows.length > 0;
}

export async function staticPageExists(slug: string) {
  const rows = await db
    .select({ id: staticPages.id })
    .from(staticPages)
    .where(and(eq(staticPages.slug, slug), eq(staticPages.isActive, true)))
    .limit(1);
  return rows.length > 0;
}
