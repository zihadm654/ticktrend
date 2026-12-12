import { ADMIN_TIME_ZONE } from "@/lib/admin/format";
import { ledgerPeriodSchema, type LedgerPeriod } from "./schema";

/** The calendar day an admin is living in, in the store's operating timezone. */
export function dhakaToday(now: Date = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: ADMIN_TIME_ZONE });
}

/** The current Dhaka month as an inclusive calendar-date range. */
export function currentMonthPeriod(now: Date = new Date()): LedgerPeriod {
  const month = dhakaToday(now).slice(0, 7);
  const [year, monthNumber] = month.split("-").map(Number);
  const last = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}

/**
 * The books page always has a period. A missing, malformed or backwards pair of
 * dates falls back to this month rather than throwing at the page boundary.
 */
export function parsePeriodParams(from?: string, to?: string, now: Date = new Date()): LedgerPeriod {
  const parsed = ledgerPeriodSchema.safeParse({ from, to });
  return parsed.success ? parsed.data : currentMonthPeriod(now);
}

/**
 * A statement defaults to the books' whole life, so it shows the opening
 * capital rather than a slice of it. A chosen range is clamped to go-live:
 * history before the books began is never claimed.
 */
export function statementPeriod(
  from: string | undefined,
  to: string | undefined,
  goLive: string,
  now: Date = new Date(),
): LedgerPeriod {
  const today = dhakaToday(now);
  const wholeLife = { from: goLive, to: today < goLive ? goLive : today };
  const parsed = ledgerPeriodSchema.safeParse({ from: from ?? goLive, to: to ?? today });
  if (!parsed.success) return wholeLife;
  const clamped = { from: parsed.data.from < goLive ? goLive : parsed.data.from, to: parsed.data.to };
  return clamped.from <= clamped.to ? clamped : wholeLife;
}
