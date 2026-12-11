ALTER TABLE "ledger_entries" DROP CONSTRAINT "ledger_entries_direction_check";--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_direction_check" CHECK ("ledger_entries"."reverses_id" IS NOT NULL OR ("ledger_entries"."kind" IN ('opening_balance', 'adjustment'))
    OR ("ledger_entries"."direction" = 'in' AND "ledger_entries"."kind" IN ('sale_collection', 'cogs_return', 'capital_contribution'))
    OR ("ledger_entries"."direction" = 'out' AND "ledger_entries"."kind" IN ('sale_return', 'cogs', 'inventory_purchase', 'expense', 'drawing', 'profit_distribution')));