import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ProductListing } from "@/components/storefront/product-listing";
import { ListingSkeleton } from "@/components/storefront/skeletons";
import { Media } from "@/components/storefront/media";
import { getBrand } from "@/lib/catalog/cached";
import { pageMetadata } from "@/lib/seo";
import type { SearchParams } from "@/lib/catalog/params";
type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<SearchParams>;
};
export async function generateMetadata({ params }: Props) {
  const brand = await getBrand((await params).slug);
  return brand
    ? pageMetadata(
        brand.name,
        `/brands/${brand.slug}`,
        brand.description ?? undefined,
        brand.heroImageUrl ?? undefined,
      )
    : {};
}
async function BrandContent({ params, searchParams }: Props) {
  const b = await getBrand((await params).slug);
  if (!b) notFound();
  return (
    <ProductListing
      title={b.name}
      description={b.description}
      path={`/brands/${b.slug}`}
      searchParams={await searchParams}
      scope={{ brand: [b.slug] }}
      crumbs={[["Home", "/"], ["Brands", "/brands"], [b.name]]}
      hero={
        <Media
          src={b.logoUrl ?? b.heroImageUrl}
          alt={b.name}
          sizes="200px"
        />
      }
    />
  );
}
export default function Brand(props: Props) {
  return (
    <Suspense fallback={<ListingSkeleton />}>
      <BrandContent {...props} />
    </Suspense>
  );
}
