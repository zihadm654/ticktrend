import { Suspense } from "react";
import { ProductListing } from "@/components/storefront/product-listing";
import { ListingSkeleton, SearchFormFallback } from "@/components/storefront/skeletons";
import { SearchForm } from "@/components/storefront/shell-controls";
import { parseCatalogParams, type SearchParams } from "@/lib/catalog/params";
import { pageMetadata } from "@/lib/seo";
export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { q } = parseCatalogParams(await searchParams);
  return {
    ...pageMetadata(q ? `Search: ${q}` : "Search", "/search"),
    robots: { index: false, follow: true },
  };
}
async function SearchContent({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const raw = await searchParams,
    { q } = parseCatalogParams(raw);
  return (
    <ProductListing
      title={q ? `Results for "${q}"` : "Search watches"}
      path="/search"
      searchParams={raw}
    />
  );
}
export default function Search({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  return (
    <>
      <Suspense fallback={<SearchFormFallback />}>
        <div className="store-width search-page-form">
          <SearchForm className="page-search" />
        </div>
      </Suspense>
      <Suspense fallback={<ListingSkeleton />}>
        <SearchContent searchParams={searchParams} />
      </Suspense>
    </>
  );
}
