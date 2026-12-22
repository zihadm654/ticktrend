import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ProductListing } from "@/components/storefront/product-listing";
import { ListingSkeleton } from "@/components/storefront/skeletons";
import { getCollection } from "@/lib/catalog/cached";
import { pageMetadata } from "@/lib/seo";
import type { SearchParams } from "@/lib/catalog/params";
type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<SearchParams>;
};
export async function generateMetadata({ params }: Props) {
  const c = await getCollection((await params).slug);
  return c
    ? pageMetadata(
        c.name,
        `/c/${c.slug}`,
        c.description ?? undefined,
        c.heroImageUrl ?? undefined,
      )
    : {};
}
async function CollectionContent({ params, searchParams }: Props) {
  const c = await getCollection((await params).slug);
  if (!c) notFound();
  return (
    <ProductListing
      title={c.name}
      description={c.description}
      path={`/c/${c.slug}`}
      searchParams={await searchParams}
      scope={c.filterJson}
    />
  );
}
export default function Collection(props: Props) {
  return (
    <Suspense fallback={<ListingSkeleton />}>
      <CollectionContent {...props} />
    </Suspense>
  );
}
