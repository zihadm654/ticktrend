ALTER TABLE "order_items" ADD COLUMN "product_id" text;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "order_items_product_idx" ON "order_items" USING btree ("product_id");--> statement-breakpoint
UPDATE "order_items" AS oi SET "product_id" = pv."product_id" FROM "product_variants" AS pv WHERE oi."variant_id" = pv."id" AND oi."product_id" IS NULL;--> statement-breakpoint
UPDATE "order_items" AS oi SET "product_id" = matched."product_id"
FROM (
  SELECT oi2."id" AS "item_id", min(p."id") AS "product_id"
  FROM "order_items" AS oi2
  JOIN "products" AS p ON p."name" = oi2."product_name"
  JOIN "brands" AS b ON b."id" = p."brand_id" AND b."name" = oi2."brand_name"
  WHERE oi2."product_id" IS NULL AND oi2."variant_id" IS NULL
  GROUP BY oi2."id"
  HAVING count(*) = 1
) AS matched
WHERE oi."id" = matched."item_id";