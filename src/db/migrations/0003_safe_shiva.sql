-- A new enum value cannot be used in the same transaction that adds it, and the
-- Drizzle migrator wraps pending migrations in one transaction. Keep both check
-- constraints free of the literal 'opening_capital': the cash whitelist simply
-- omits it, and the direction rule treats every non-outflow kind as an inflow.
ALTER TYPE "public"."ledger_entry_kind" ADD VALUE 'opening_capital' BEFORE 'sale_collection';--> statement-breakpoint
ALTER TABLE "ledger_entries" DROP CONSTRAINT "ledger_entries_affects_cash_check";--> statement-breakpoint
ALTER TABLE "ledger_entries" DROP CONSTRAINT "ledger_entries_direction_check";--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_affects_cash_check" CHECK ("ledger_entries"."affects_cash" = ("ledger_entries"."kind" IN ('opening_balance', 'sale_collection', 'sale_return', 'inventory_purchase', 'expense', 'capital_contribution', 'drawing', 'profit_distribution', 'adjustment')));--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_direction_check" CHECK ("ledger_entries"."reverses_id" IS NOT NULL OR ("ledger_entries"."kind" IN ('opening_balance', 'adjustment'))
    OR ("ledger_entries"."direction" = 'out' AND "ledger_entries"."kind" IN ('sale_return', 'cogs', 'inventory_purchase', 'expense', 'drawing', 'profit_distribution'))
    OR ("ledger_entries"."direction" = 'in' AND "ledger_entries"."kind" NOT IN ('sale_return', 'cogs', 'inventory_purchase', 'expense', 'drawing', 'profit_distribution')));