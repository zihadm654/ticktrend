CREATE TYPE "public"."ledger_direction" AS ENUM('in', 'out');--> statement-breakpoint
CREATE TYPE "public"."ledger_entry_kind" AS ENUM('opening_balance', 'sale_collection', 'sale_return', 'cogs', 'cogs_return', 'inventory_purchase', 'expense', 'capital_contribution', 'drawing', 'profit_distribution', 'adjustment');--> statement-breakpoint
CREATE TYPE "public"."money_account_kind" AS ENUM('cash', 'bkash', 'nagad', 'bank');--> statement-breakpoint
CREATE TABLE "capital_holders" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"ownership_bp" integer NOT NULL,
	"profit_share_bp" integer NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "capital_holders_ownership_bp_check" CHECK ("capital_holders"."ownership_bp" BETWEEN 0 AND 10000),
	CONSTRAINT "capital_holders_profit_share_bp_check" CHECK ("capital_holders"."profit_share_bp" BETWEEN 0 AND 10000)
);
--> statement-breakpoint
CREATE TABLE "expense_categories" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expense_categories_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "ledger_entries" (
	"id" text PRIMARY KEY NOT NULL,
	"occurred_at" date NOT NULL,
	"kind" "ledger_entry_kind" NOT NULL,
	"direction" "ledger_direction" NOT NULL,
	"amount" integer NOT NULL,
	"affects_cash" boolean NOT NULL,
	"money_account_id" text NOT NULL,
	"holder_id" text,
	"order_id" text,
	"expense_category_id" text,
	"group_id" text,
	"reverses_id" text,
	"voided_at" timestamp with time zone,
	"note" text,
	"actor" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ledger_entries_amount_check" CHECK ("ledger_entries"."amount" > 0),
	CONSTRAINT "ledger_entries_affects_cash_check" CHECK ("ledger_entries"."affects_cash" = ("ledger_entries"."kind" NOT IN ('cogs', 'cogs_return'))),
	CONSTRAINT "ledger_entries_direction_check" CHECK (("ledger_entries"."kind" IN ('opening_balance', 'adjustment'))
    OR ("ledger_entries"."direction" = 'in' AND "ledger_entries"."kind" IN ('sale_collection', 'cogs_return', 'capital_contribution'))
    OR ("ledger_entries"."direction" = 'out' AND "ledger_entries"."kind" IN ('sale_return', 'cogs', 'inventory_purchase', 'expense', 'drawing', 'profit_distribution')))
);
--> statement-breakpoint
CREATE TABLE "money_accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"kind" "money_account_kind" NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "cost_price" integer;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_money_account_id_money_accounts_id_fk" FOREIGN KEY ("money_account_id") REFERENCES "public"."money_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_holder_id_capital_holders_id_fk" FOREIGN KEY ("holder_id") REFERENCES "public"."capital_holders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_expense_category_id_expense_categories_id_fk" FOREIGN KEY ("expense_category_id") REFERENCES "public"."expense_categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_reverses_id_ledger_entries_id_fk" FOREIGN KEY ("reverses_id") REFERENCES "public"."ledger_entries"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ledger_entries_occurred_idx" ON "ledger_entries" USING btree ("occurred_at");--> statement-breakpoint
CREATE INDEX "ledger_entries_account_occurred_idx" ON "ledger_entries" USING btree ("money_account_id","occurred_at");--> statement-breakpoint
CREATE INDEX "ledger_entries_holder_occurred_idx" ON "ledger_entries" USING btree ("holder_id","occurred_at");--> statement-breakpoint
CREATE INDEX "ledger_entries_order_idx" ON "ledger_entries" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "ledger_entries_kind_idx" ON "ledger_entries" USING btree ("kind");--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_cost_price_check" CHECK ("order_items"."cost_price" IS NULL OR "order_items"."cost_price" >= 0);