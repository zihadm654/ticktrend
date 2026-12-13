import { and, desc, eq, lte, sql } from "drizzle-orm";
import type { DbExecutor } from "@/db";
import { capitalHolders, holderProfitShares } from "@/db/schema";
import { ADMIN_TIME_ZONE } from "@/lib/admin/format";

/**
 * Profit-share history. The holder row is today's share; this module answers
 * "what was the share on that statement's end date?" so a later change never
 * rewrites a past statement.
 */

export type ShareAsOf = {
  profitShareBp: number;
  /** The entry's effective date, or null when no dated entry applied. */
  effectiveFrom: string | null;
};

export function todayInDhaka(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: ADMIN_TIME_ZONE });
}

/** A new or changed share starts today, or at a go-live date still in the future. */
export function shareEffectiveDate(goLive: string | null, today: string): string {
  return goLive && goLive > today ? goLive : today;
}

/**
 * The share in force at `date`. A holder with no history at all falls back to
 * the current row so legacy and fixture data keep working; a holder whose
 * history starts later has no share yet, so they do not receive profit from
 * before they joined.
 */
export async function getShareAsOf(
  executor: DbExecutor,
  holder: { id: string; profitShareBp: number },
  date: string,
): Promise<ShareAsOf> {
  const [entry] = await executor
    .select({ profitShareBp: holderProfitShares.profitShareBp, effectiveFrom: holderProfitShares.effectiveFrom })
    .from(holderProfitShares)
    .where(and(eq(holderProfitShares.holderId, holder.id), lte(holderProfitShares.effectiveFrom, date)))
    .orderBy(desc(holderProfitShares.effectiveFrom))
    .limit(1);
  if (entry) return entry;

  const [any] = await executor
    .select({ id: holderProfitShares.id })
    .from(holderProfitShares)
    .where(eq(holderProfitShares.holderId, holder.id))
    .limit(1);
  return any ? { profitShareBp: 0, effectiveFrom: null } : { profitShareBp: holder.profitShareBp, effectiveFrom: null };
}

/** One row per holder and date, so saving twice on the same day is idempotent. */
export async function recordProfitShare(
  executor: DbExecutor,
  holderId: string,
  profitShareBp: number,
  effectiveFrom: string,
): Promise<void> {
  await executor
    .insert(holderProfitShares)
    .values({ holderId, profitShareBp, effectiveFrom })
    .onConflictDoUpdate({
      target: [holderProfitShares.holderId, holderProfitShares.effectiveFrom],
      set: { profitShareBp },
    });
}

/** Give every holder a defined starting share when the books begin. */
export async function ensureInitialShares(executor: DbExecutor, effectiveFrom: string): Promise<void> {
  const holders = await executor
    .select({ id: capitalHolders.id, profitShareBp: capitalHolders.profitShareBp })
    .from(capitalHolders);
  if (!holders.length) return;
  await executor
    .insert(holderProfitShares)
    .values(holders.map((holder) => ({ holderId: holder.id, profitShareBp: holder.profitShareBp, effectiveFrom })))
    .onConflictDoUpdate({
      target: [holderProfitShares.holderId, holderProfitShares.effectiveFrom],
      set: { profitShareBp: sql`excluded.profit_share_bp` },
    });
}
