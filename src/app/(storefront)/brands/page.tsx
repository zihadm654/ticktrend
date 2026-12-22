import { Suspense } from "react";
import { io } from "next/cache";
import { Breadcrumbs } from "@/components/storefront/ui";
import { BrandIndex } from "@/components/storefront/brand-index";
import { TextPageSkeleton } from "@/components/storefront/skeletons";
import { getNavigation } from "@/lib/catalog/cached";
import { pageMetadata } from "@/lib/seo";
export const metadata = pageMetadata("Brands", "/brands");
async function BrandsContent() {
  await io();
  const { brands } = await getNavigation();
  return (
    <div className="store-width brand-page">
      <Breadcrumbs items={[["Home", "/"], ["Brands"]]} />
      <header className="listing-header">
        <div>
          <h1>Watch houses</h1>
          <p className="listing-description">
            {brands.length} {brands.length === 1 ? "house" : "houses"} in our catalog
          </p>
        </div>
      </header>
      <BrandIndex brands={brands} />
    </div>
  );
}
export default function Brands() {
  return (
    <Suspense fallback={<TextPageSkeleton />}>
      <BrandsContent />
    </Suspense>
  );
}
