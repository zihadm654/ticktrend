import { Suspense } from "react";
import { ProductListing } from "@/components/storefront/product-listing";
import { ListingSkeleton } from "@/components/storefront/skeletons";
import { pageMetadata } from "@/lib/seo";
import type { SearchParams } from "@/lib/catalog/params";
export const metadata = pageMetadata("All watches", "/products");
async function ProductsContent({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  return (
    <ProductListing
      title="All watches"
      path="/products"
      searchParams={await searchParams}
    />
  );
}
export default function Products({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  return (
    <Suspense fallback={<ListingSkeleton />}>
      <ProductsContent searchParams={searchParams} />
    </Suspense>
  );
}
