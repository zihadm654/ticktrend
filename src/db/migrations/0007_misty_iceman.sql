ALTER TYPE "public"."ledger_entry_kind" ADD VALUE 'opening_stock' BEFORE 'sale_collection';--> statement-breakpoint
ALTER TABLE "ledger_entries" DROP CONSTRAINT "ledger_entries_affects_cash_check";--> statement-breakpoint
ALTER TABLE "ledger_entries" DROP CONSTRAINT "ledger_entries_direction_check";--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_affects_cash_check" CHECK ("ledger_entries"."affects_cash" = ("ledger_entries"."kind"::text NOT IN ('cogs', 'cogs_return', 'opening_capital', 'opening_stock')));--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_direction_check" CHECK ("ledger_entries"."reverses_id" IS NOT NULL OR ("ledger_entries"."kind"::text IN ('opening_balance', 'adjustment'))
    OR ("ledger_entries"."direction" = 'in' AND "ledger_entries"."kind"::text IN ('opening_capital', 'opening_stock', 'sale_collection', 'cogs_return', 'capital_contribution'))
    OR ("ledger_entries"."direction" = 'out' AND "ledger_entries"."kind"::text IN ('sale_return', 'cogs', 'inventory_purchase', 'expense', 'drawing', 'profit_distribution')));
