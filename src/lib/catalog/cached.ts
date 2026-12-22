import { cacheLife, cacheTag } from "next/cache";
import { env } from "@/lib/env";
import {
  getBanners as loadBanners,
  getBrand as loadBrand,
  getBrandSpotlights as loadBrandSpotlights,
  getCollection as loadCollection,
  getNavigation as loadNavigation,
  getSections as loadSections,
  getStaticPage as loadStaticPage,
} from "./content";
import {
  getCardsByIds as loadCardsByIds,
  getFacets as loadFacets,
  getProduct as loadProduct,
  queryCatalog as loadQueryCatalog,
  searchSuggestions as loadSearchSuggestions,
} from "./query";
import { HOMEPAGE_TAG, NAVIGATION_TAG, PAGES_TAG, PRODUCTS_TAG, REVIEWS_TAG } from "./tags";

type CatalogOptions = NonNullable<Parameters<typeof loadQueryCatalog>[1]>;

/*
 * Storefront reads are cached with shared "use cache" entries in normal mode.
 * In DEMO_MODE the database routes every query to the visitor's sandbox via
 * request headers, so those reads must bypass the shared cache entirely.
 * Plain Node tests also bypass it because there is no Next cache runtime.
 *
 * Callers sit inside <Suspense>: static-shell components await io() first so
 * builds stay database-free, while dynamic routes await their URL data first.
 * Per-link prefetches can therefore advance into these cached reads.
 */
const bypassCache = () => process.env.NODE_ENV === "test" || env.DEMO_MODE;

export async function getNavigation() {
  if (bypassCache()) return loadNavigation();
  return cachedNavigation();
}
async function cachedNavigation() {
  "use cache";
  cacheLife("hours");
  cacheTag(NAVIGATION_TAG);
  return loadNavigation();
}

export async function getBrandSpotlights() {
  if (bypassCache()) return loadBrandSpotlights();
  return cachedBrandSpotlights();
}
async function cachedBrandSpotlights() {
  "use cache";
  cacheLife("hours");
  cacheTag(NAVIGATION_TAG);
  return loadBrandSpotlights();
}

export async function getBanners() {
  if (bypassCache()) return loadBanners();
  return cachedBanners();
}
async function cachedBanners() {
  "use cache";
  cacheLife("minutes");
  cacheTag(HOMEPAGE_TAG);
  return loadBanners();
}

export async function getSections() {
  if (bypassCache()) return loadSections();
  return cachedSections();
}
async function cachedSections() {
  "use cache";
  cacheLife("minutes");
  cacheTag(HOMEPAGE_TAG);
  return loadSections();
}

export async function getBrand(slug: string) {
  if (bypassCache()) return loadBrand(slug);
  return cachedBrand(slug);
}
async function cachedBrand(slug: string) {
  "use cache";
  cacheLife("hours");
  cacheTag(PRODUCTS_TAG);
  return loadBrand(slug);
}

export async function getCollection(slug: string) {
  if (bypassCache()) return loadCollection(slug);
  return cachedCollection(slug);
}
async function cachedCollection(slug: string) {
  "use cache";
  cacheLife("hours");
  cacheTag(PRODUCTS_TAG);
  return loadCollection(slug);
}

export async function getStaticPage(slug: string) {
  if (bypassCache()) return loadStaticPage(slug);
  return cachedStaticPage(slug);
}
async function cachedStaticPage(slug: string) {
  "use cache";
  cacheLife("hours");
  cacheTag(PAGES_TAG);
  return loadStaticPage(slug);
}

export async function queryCatalog(
  raw: Record<string, unknown> = {},
  options: CatalogOptions = {},
) {
  if (bypassCache()) return loadQueryCatalog(raw, options);
  return cachedQueryCatalog(raw, options);
}
async function cachedQueryCatalog(raw: Record<string, unknown>, options: CatalogOptions) {
  "use cache";
  cacheLife("minutes");
  cacheTag(PRODUCTS_TAG, REVIEWS_TAG);
  return loadQueryCatalog(raw, options);
}

export async function getFacets(
  raw: Record<string, unknown>,
  scopeRaw: Record<string, unknown> = {},
) {
  if (bypassCache()) return loadFacets(raw, scopeRaw);
  return cachedFacets(raw, scopeRaw);
}
async function cachedFacets(raw: Record<string, unknown>, scopeRaw: Record<string, unknown>) {
  "use cache";
  cacheLife("minutes");
  cacheTag(PRODUCTS_TAG);
  return loadFacets(raw, scopeRaw);
}

export async function getCardsByIds(ids: string[]) {
  if (bypassCache()) return loadCardsByIds(ids);
  return cachedCardsByIds(ids);
}
async function cachedCardsByIds(ids: string[]) {
  "use cache";
  cacheLife("minutes");
  cacheTag(PRODUCTS_TAG, REVIEWS_TAG);
  return loadCardsByIds(ids);
}

export async function getProduct(slug: string) {
  if (bypassCache()) return loadProduct(slug);
  return cachedProduct(slug);
}
async function cachedProduct(slug: string) {
  "use cache";
  cacheLife("minutes");
  cacheTag(PRODUCTS_TAG);
  return loadProduct(slug);
}

export async function searchSuggestions(q: string) {
  if (bypassCache()) return loadSearchSuggestions(q);
  return cachedSearchSuggestions(q);
}
async function cachedSearchSuggestions(q: string) {
  "use cache";
  cacheLife("minutes");
  cacheTag(PRODUCTS_TAG, REVIEWS_TAG);
  return loadSearchSuggestions(q);
}
