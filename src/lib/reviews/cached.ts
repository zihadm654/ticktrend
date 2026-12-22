import { cacheLife, cacheTag } from "next/cache";
import { env } from "@/lib/env";
import { REVIEWS_TAG } from "@/lib/catalog/tags";
import { getProductReviews as loadProductReviews, getRatingsFor as loadRatingsFor } from "./server";

/*
 * Cached review reads share the same Suspense contract as catalog reads:
 * callers defer static shells with io() or await URL data before calling.
 * DEMO_MODE bypasses the shared cache so sandbox reads route per visitor.
 */
const bypassCache = () => process.env.NODE_ENV === "test" || env.DEMO_MODE;

export async function getProductReviews(productId: string, page = 1) {
  if (bypassCache()) return loadProductReviews(productId, page);
  return cachedProductReviews(productId, page);
}
async function cachedProductReviews(productId: string, page: number) {
  "use cache";
  cacheLife("minutes");
  cacheTag(REVIEWS_TAG);
  return loadProductReviews(productId, page);
}

/** Approved-review average/count for one product, or undefined when none exist. */
export async function getProductRating(productId: string) {
  if (bypassCache()) return (await loadRatingsFor([productId])).get(productId);
  return cachedProductRating(productId);
}
async function cachedProductRating(productId: string) {
  "use cache";
  cacheLife("minutes");
  cacheTag(REVIEWS_TAG);
  return (await loadRatingsFor([productId])).get(productId);
}
