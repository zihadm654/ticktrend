DO $$
DECLARE missing bigint;
BEGIN
  SELECT count(*) INTO missing FROM "product_variants" WHERE "cost_price" IS NULL;
  IF missing > 0 THEN
    RAISE EXCEPTION 'Cannot require product option costs: % product_variants rows still have no cost. Set every option cost in Admin > Products, then rerun pnpm db:migrate.', missing;
  END IF;
END $$;--> statement-breakpoint
-- A returned order already nets its sale and cost to zero, so its frozen cost
-- has no financial effect. Fill it from the option so a deploy is never blocked
-- by a returned line the old correction screen could not show. If the option was
-- deleted, zero is the only value left and still nets to zero.
UPDATE "order_items" AS oi
SET "cost_price" = COALESCE(
  (SELECT pv."cost_price" FROM "product_variants" AS pv WHERE pv."id" = oi."variant_id"),
  0
)
FROM "orders" AS o
WHERE o."id" = oi."order_id"
  AND o."status" = 'returned'
  AND oi."cost_price" IS NULL;--> statement-breakpoint
DO $$
DECLARE missing bigint;
BEGIN
  SELECT count(*) INTO missing
  FROM "order_items" AS oi
  INNER JOIN "orders" AS o ON o."id" = oi."order_id"
  WHERE oi."cost_price" IS NULL AND o."status" = 'delivered';
  IF missing > 0 THEN
    RAISE EXCEPTION 'Cannot require frozen order costs: % delivered order_items rows still have no cost. Clear the cost correction queue in Admin > Books, then rerun pnpm db:migrate.', missing;
  END IF;
END $$;--> statement-breakpoint
-- No unsold line belongs in the correction queue. Snapshot the option's current
-- cost onto pending, confirmed, packed, shipped and cancelled lines so the column
-- can be required; confirmation still refreshes a pending line before a sale is
-- accepted, and delivery only ever reads a frozen cost.
UPDATE "order_items" AS oi
SET "cost_price" = COALESCE(
  (SELECT pv."cost_price" FROM "product_variants" AS pv WHERE pv."id" = oi."variant_id"),
  0
)
WHERE oi."cost_price" IS NULL
  AND EXISTS (
    SELECT 1 FROM "orders" AS o
    WHERE o."id" = oi."order_id" AND o."status" NOT IN ('delivered', 'returned')
  );--> statement-breakpoint
DO $$
DECLARE missing bigint;
BEGIN
  SELECT count(*) INTO missing FROM "order_items" WHERE "cost_price" IS NULL;
  IF missing > 0 THEN
    RAISE EXCEPTION 'Cannot require frozen order costs: % order_items rows still have no cost after the unsold-line backfill.', missing;
  END IF;
END $$;--> statement-breakpoint
ALTER TABLE "order_items" DROP CONSTRAINT "order_items_cost_price_check";--> statement-breakpoint
ALTER TABLE "product_variants" DROP CONSTRAINT "variants_cost_check";--> statement-breakpoint
ALTER TABLE "order_items" ALTER COLUMN "cost_price" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "product_variants" ALTER COLUMN "cost_price" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_cost_price_check" CHECK ("order_items"."cost_price" >= 0);--> statement-breakpoint
ALTER TABLE "product_variants" ADD CONSTRAINT "variants_cost_check" CHECK ("product_variants"."cost_price" >= 0);
