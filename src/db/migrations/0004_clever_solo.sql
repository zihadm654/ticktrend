CREATE TABLE "holder_profit_shares" (
	"id" text PRIMARY KEY NOT NULL,
	"holder_id" text NOT NULL,
	"profit_share_bp" integer NOT NULL,
	"effective_from" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "holder_profit_shares_profit_share_bp_check" CHECK ("holder_profit_shares"."profit_share_bp" BETWEEN 0 AND 10000)
);
--> statement-breakpoint
ALTER TABLE "holder_profit_shares" ADD CONSTRAINT "holder_profit_shares_holder_id_capital_holders_id_fk" FOREIGN KEY ("holder_id") REFERENCES "public"."capital_holders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "holder_profit_shares_holder_date_idx" ON "holder_profit_shares" USING btree ("holder_id","effective_from");--> statement-breakpoint
-- Backfill: today's share is treated as effective from go-live, or from the
-- holder's creation date while the books have not started.
INSERT INTO "holder_profit_shares" ("id", "holder_id", "profit_share_bp", "effective_from")
SELECT md5(random()::text || clock_timestamp()::text || h.id), h.id, h.profit_share_bp,
  COALESCE(
    (SELECT s.value #>> '{}' FROM "settings" s WHERE s.key = 'accounting.goLiveDate' AND (s.value #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
    to_char(h.created_at AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD')
  )::date
FROM "capital_holders" h
ON CONFLICT ("holder_id", "effective_from") DO NOTHING;