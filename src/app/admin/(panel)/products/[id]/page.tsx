import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { products, productImages } from "@/db/schema";
import { requireAdmin } from "@/lib/admin/session";
import { editorChoices } from "@/lib/admin/choices";
import { productRemoval } from "@/lib/admin/catalog";
import { ProductEditor } from "@/components/admin/product-editor";
export default async function Product({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAdmin();
  const { id } = await params;
  const choices = await editorChoices();
  const p =
    id === "new"
      ? undefined
      : await db.query.products.findFirst({
          where: eq(products.id, id),
          with: {
            variants: true,
            images: { orderBy: asc(productImages.sortOrder) },
            features: true,
          },
        });
  if (id !== "new" && !p) notFound();
  const removal = p && (await productRemoval(p.id));
  return (
    <ProductEditor
        key={p?.updatedAt.toISOString() ?? "new"}
        id={p?.id}
        choices={choices}
        removal={removal}
        initial={
          p
            ? {
                ...p,
                variants: p.variants.map((v) => ({
                  ...v,
                  expectedStock: v.stockQuantity,
                })),
                images: p.images.map((v) => ({ url: v.url, alt: v.alt })),
                featureIds: p.features.map((v) => v.featureId),
              }
            : undefined
        }
      />
  );
}

export const instant = false;
