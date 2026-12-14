ALTER TABLE "expense_categories" ADD COLUMN "is_overhead" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "courier_cost" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_courier_cost_check" CHECK ("orders"."courier_cost" >= 0);