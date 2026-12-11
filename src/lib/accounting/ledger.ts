import { and, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  capitalHolders,
  expenseCategories,
  ledgerEntries,
  moneyAccounts,
  orders,
  productVariants,
  type LedgerEntryKind,
} from "@/db/schema";
import { CONFIRMED_OR_LATER } from "@/lib/admin/revenue";
import { ADMIN_TIME_ZONE } from "@/lib/admin/format";
import { assertAccountingEnabled } from "./availability";
import {
  affectsCash,
  allowedDirections,
  COGS_KINDS,
  COLLECTION_KINDS,
  oppositeDirection,
  PROFIT_KINDS,
  type ProfitKind,
} from "./kinds";
import {
  ledgerEntryInputSchema,
  ledgerIdSchema,
  ledgerPeriodSchema,
  voidEntryInputSchema,
  type LedgerPeriod,
} from "./schema";
import { getGoLiveDate } from "./settings";

/**
 * The one module every figure in the accounting section flows through. Nothing
 * above it may compute money arithmetic for itself: reports are sums over
 * immutable ledger rows, and wallet balances are derived, never stored.
 */

const DHAKA = sql.raw(`'${ADMIN_TIME_ZONE}'`);
const signedTotal = sql<string>`coalesce(sum(case when ${ledgerEntries.direction} = 'in' then ${ledgerEntries.amount} else -${ledgerEntries.amount} end), 0)::bigint`;
const wholeTaka = (value: unknown): number => Number(value ?? 0);

export type MoneyAccountBalance = {
  id: string;
  name: string;
  kind: (typeof moneyAccounts.$inferSelect)["kind"];
  isActive: boolean;
  /** All-time cash in the account from every cash-affecting entry. */
  balance: number;
  /** Cash moved inside the requested period, or null when no period was given. */
  periodMovement: number | null;
};

export type PeriodTotals = {
  /** Sale collections minus returns in the period. */
  collected: number;
  /** Frozen cost of delivered watches minus returned cost in the period. */
  cogs: number;
  /** Expenses paid in the period. */
  expenses: number;
  /** Profit-bearing corrections in the period. */
  adjustments: number;
  /** Collections − COGS − expenses + adjustments. */
  tradingProfit: number;
  /** Order value for confirmed-or-later orders created in the period. */
  earned: number;
  /** The same movements, split by profit-bearing kind. */
  byKind: Record<ProfitKind, number>;
};

export type StockAtCost = {
  value: number;
  unitsWithKnownCost: number;
  unitsWithUnknownCost: number;
};

function periodRange(period: LedgerPeriod) {
  return and(gte(ledgerEntries.occurredAt, period.from), lte(ledgerEntries.occurredAt, period.to));
}

/** Post exactly one entry. The only way a row enters the ledger. */
export async function postEntry(input: unknown): Promise<typeof ledgerEntries.$inferSelect> {
  assertAccountingEnabled();
  const entry = ledgerEntryInputSchema.parse(input);
  const directions = allowedDirections(entry.kind);
  if (!directions.includes(entry.direction))
    throw new Error(`A ${entry.kind} entry cannot move ${entry.direction}.`);

  const goLive = await getGoLiveDate();
  if (goLive && entry.occurredAt < goLive)
    throw new Error(`Entries cannot be dated before the books began on ${goLive}.`);

  const [account] = await db
    .select({ id: moneyAccounts.id, isActive: moneyAccounts.isActive })
    .from(moneyAccounts)
    .where(eq(moneyAccounts.id, entry.moneyAccountId))
    .limit(1);
  if (!account) throw new Error("Money account not found.");
  if (!account.isActive) throw new Error("Money account is inactive.");

  if (entry.holderId) {
    const [holder] = await db
      .select({ id: capitalHolders.id })
      .from(capitalHolders)
      .where(eq(capitalHolders.id, entry.holderId))
      .limit(1);
    if (!holder) throw new Error("Holder not found.");
  }
  if (entry.expenseCategoryId) {
    const [category] = await db
      .select({ id: expenseCategories.id })
      .from(expenseCategories)
      .where(eq(expenseCategories.id, entry.expenseCategoryId))
      .limit(1);
    if (!category) throw new Error("Expense category not found.");
  }
  if (entry.orderId) {
    const [order] = await db.select({ id: orders.id }).from(orders).where(eq(orders.id, entry.orderId)).limit(1);
    if (!order) throw new Error("Order not found.");
  }

  const [saved] = await db
    .insert(ledgerEntries)
    .values({
      occurredAt: entry.occurredAt,
      kind: entry.kind,
      direction: entry.direction,
      amount: entry.amount,
      affectsCash: affectsCash(entry.kind),
      moneyAccountId: entry.moneyAccountId,
      holderId: entry.holderId ?? null,
      orderId: entry.orderId ?? null,
      expenseCategoryId: entry.expenseCategoryId ?? null,
      groupId: entry.groupId ?? null,
      note: entry.note ?? null,
      actor: entry.actor,
    })
    .returning();
  return saved;
}

/**
 * Void an entry without erasing it: mark the original and post the reversal in
 * one transaction. The reversal keeps the original's date and kind and flips
 * its direction, so every sum nets to zero without special-casing voiding.
 */
export async function voidEntry(
  id: string,
  input: unknown,
): Promise<{ original: typeof ledgerEntries.$inferSelect; reversal: typeof ledgerEntries.$inferSelect }> {
  assertAccountingEnabled();
  const entryId = ledgerIdSchema.parse(id);
  const { actor, reason } = voidEntryInputSchema.parse(input);

  const [original] = await db.select().from(ledgerEntries).where(eq(ledgerEntries.id, entryId)).limit(1);
  if (!original) throw new Error("Ledger entry not found.");
  if (original.voidedAt) throw new Error("This entry has already been voided.");
  if (original.reversesId) throw new Error("A reversal cannot be voided.");

  return db.transaction(async (tx) => {
    // Guard inside the update so two concurrent voids cannot both win.
    const [voided] = await tx
      .update(ledgerEntries)
      .set({ voidedAt: new Date() })
      .where(and(eq(ledgerEntries.id, entryId), isNull(ledgerEntries.voidedAt)))
      .returning();
    if (!voided) throw new Error("This entry has already been voided.");

    const [reversal] = await tx
      .insert(ledgerEntries)
      .values({
        occurredAt: original.occurredAt,
        kind: original.kind,
        direction: oppositeDirection(original.direction),
        amount: original.amount,
        affectsCash: original.affectsCash,
        moneyAccountId: original.moneyAccountId,
        holderId: original.holderId,
        orderId: original.orderId,
        expenseCategoryId: original.expenseCategoryId,
        groupId: original.groupId,
        reversesId: original.id,
        note: reason ?? `Reversal of ${original.id}`,
        actor,
      })
      .returning();
    return { original: voided, reversal };
  });
}

/** Wallet balances always come from cash-affecting entries, never stored. */
export async function getAccountBalances(periodInput?: unknown): Promise<MoneyAccountBalance[]> {
  assertAccountingEnabled();
  const period = periodInput === undefined ? null : ledgerPeriodSchema.parse(periodInput);
  const movement = period
    ? sql<string>`coalesce(sum(case when ${ledgerEntries.occurredAt} between ${period.from} and ${period.to} then (case when ${ledgerEntries.direction} = 'in' then ${ledgerEntries.amount} else -${ledgerEntries.amount} end) else 0 end), 0)::bigint`
    : null;

  const [accounts, totals] = await Promise.all([
    db
      .select({
        id: moneyAccounts.id,
        name: moneyAccounts.name,
        kind: moneyAccounts.kind,
        isActive: moneyAccounts.isActive,
      })
      .from(moneyAccounts)
      .orderBy(moneyAccounts.kind, moneyAccounts.name),
    db
      .select({
        moneyAccountId: ledgerEntries.moneyAccountId,
        balance: signedTotal,
        periodMovement: movement ?? sql<string>`0::bigint`,
      })
      .from(ledgerEntries)
      .where(eq(ledgerEntries.affectsCash, true))
      .groupBy(ledgerEntries.moneyAccountId),
  ]);
  const byAccount = new Map(totals.map((row) => [row.moneyAccountId, row]));

  return accounts.map((account) => {
    const row = byAccount.get(account.id);
    return {
      ...account,
      balance: wholeTaka(row?.balance),
      periodMovement: movement ? wholeTaka(row?.periodMovement) : null,
    };
  });
}

/** The report behind the books page: one query for profit, one for earned orders. */
export async function getPeriodTotals(periodInput: unknown): Promise<PeriodTotals> {
  assertAccountingEnabled();
  const period = ledgerPeriodSchema.parse(periodInput);
  const goLive = await getGoLiveDate();
  const earnedFrom = goLive && goLive > period.from ? goLive : period.from;

  const [profitRows, [earnedRow]] = await Promise.all([
    db
      .select({ kind: ledgerEntries.kind, total: signedTotal })
      .from(ledgerEntries)
      .where(and(periodRange(period), inArray(ledgerEntries.kind, [...PROFIT_KINDS])))
      .groupBy(ledgerEntries.kind),
    db
      .select({ total: sql<string>`coalesce(sum(${orders.total}), 0)::bigint` })
      .from(orders)
      .where(
        and(
          sql`${orders.status} in ${CONFIRMED_OR_LATER}`,
          sql`(${orders.createdAt} at time zone ${DHAKA})::date >= ${earnedFrom}`,
          sql`(${orders.createdAt} at time zone ${DHAKA})::date <= ${period.to}`,
        ),
      ),
  ]);

  const byKind = Object.fromEntries(PROFIT_KINDS.map((kind) => [kind, 0])) as Record<ProfitKind, number>;
  for (const row of profitRows) byKind[row.kind as ProfitKind] = wholeTaka(row.total);

  const sumKind = (kinds: readonly ProfitKind[]) => kinds.reduce((total, kind) => total + byKind[kind], 0);
  return {
    collected: sumKind(COLLECTION_KINDS),
    // Report costs as positive amounts that were subtracted, while the
    // authoritative profit figure stays the signed sum of profit kinds.
    cogs: 0 - sumKind(COGS_KINDS),
    expenses: 0 - byKind.expense,
    adjustments: byKind.adjustment,
    tradingProfit: sumKind(PROFIT_KINDS),
    earned: wholeTaka(earnedRow?.total),
    byKind,
  };
}

/**
 * Catalog value at cost, reported next to the ledger figure but never mixed
 * into it: once a cost price is edited the two legitimately disagree.
 */
export async function getStockAtCost(): Promise<StockAtCost> {
  assertAccountingEnabled();
  const [row] = await db
    .select({
      value: sql<string>`coalesce(sum(${productVariants.costPrice}::bigint * ${productVariants.stockQuantity}), 0)::bigint`,
      known: sql<string>`coalesce(sum(${productVariants.stockQuantity}) filter (where ${productVariants.costPrice} is not null), 0)::bigint`,
      unknown: sql<string>`coalesce(sum(${productVariants.stockQuantity}) filter (where ${productVariants.costPrice} is null), 0)::bigint`,
    })
    .from(productVariants);
  return {
    value: wholeTaka(row?.value),
    unitsWithKnownCost: wholeTaka(row?.known),
    unitsWithUnknownCost: wholeTaka(row?.unknown),
  };
}

export type LedgerEntryView = typeof ledgerEntries.$inferSelect & {
  moneyAccountName: string | null;
  expenseCategoryName: string | null;
  holderName: string | null;
};

export type LedgerEntryFilter = {
  /** Inclusive calendar-date window. Omit for all time. */
  period?: LedgerPeriod;
  kinds?: readonly LedgerEntryKind[];
  moneyAccountId?: string;
  expenseCategoryId?: string;
  holderId?: string;
  orderId?: string;
  limit?: number;
};

export type LedgerEntryList = {
  entries: LedgerEntryView[];
  /** Money into the shop across the filtered rows (reversals of expenses). */
  inflow: number;
  /** Money out across the filtered rows. */
  outflow: number;
  /** Outflow − inflow: the net effect of the filtered rows. */
  net: number;
};

function filterConditions(filter: LedgerEntryFilter) {
  const conditions = [];
  if (filter.period) {
    const period = ledgerPeriodSchema.parse(filter.period);
    conditions.push(gte(ledgerEntries.occurredAt, period.from), lte(ledgerEntries.occurredAt, period.to));
  }
  if (filter.kinds?.length) conditions.push(inArray(ledgerEntries.kind, [...filter.kinds]));
  if (filter.moneyAccountId) conditions.push(eq(ledgerEntries.moneyAccountId, filter.moneyAccountId));
  if (filter.expenseCategoryId) conditions.push(eq(ledgerEntries.expenseCategoryId, filter.expenseCategoryId));
  if (filter.holderId) conditions.push(eq(ledgerEntries.holderId, filter.holderId));
  if (filter.orderId) conditions.push(eq(ledgerEntries.orderId, filter.orderId));
  return conditions.length ? and(...conditions) : undefined;
}

/** One filtered slice of the ledger, already joined to the names it needs. */
export async function listEntries(filter: LedgerEntryFilter = {}): Promise<LedgerEntryList> {
  assertAccountingEnabled();
  const where = filterConditions(filter);
  const [rows, [sums]] = await Promise.all([
    db
      .select({
        entry: ledgerEntries,
        moneyAccountName: moneyAccounts.name,
        expenseCategoryName: expenseCategories.name,
        holderName: capitalHolders.name,
      })
      .from(ledgerEntries)
      .leftJoin(moneyAccounts, eq(ledgerEntries.moneyAccountId, moneyAccounts.id))
      .leftJoin(expenseCategories, eq(ledgerEntries.expenseCategoryId, expenseCategories.id))
      .leftJoin(capitalHolders, eq(ledgerEntries.holderId, capitalHolders.id))
      .where(where)
      .orderBy(desc(ledgerEntries.occurredAt), desc(ledgerEntries.createdAt))
      .limit(filter.limit ?? 500),
    db
      .select({
        inflow: sql<string>`coalesce(sum(case when ${ledgerEntries.direction} = 'in' then ${ledgerEntries.amount} else 0 end), 0)::bigint`,
        outflow: sql<string>`coalesce(sum(case when ${ledgerEntries.direction} = 'out' then ${ledgerEntries.amount} else 0 end), 0)::bigint`,
      })
      .from(ledgerEntries)
      .where(where),
  ]);
  const inflow = wholeTaka(sums?.inflow);
  const outflow = wholeTaka(sums?.outflow);
  return {
    entries: rows.map(({ entry, ...names }) => ({ ...entry, ...names })),
    inflow,
    outflow,
    net: outflow - inflow,
  };
}

export async function getEntry(id: string): Promise<typeof ledgerEntries.$inferSelect | null> {
  assertAccountingEnabled();
  const entryId = ledgerIdSchema.parse(id);
  const [entry] = await db.select().from(ledgerEntries).where(eq(ledgerEntries.id, entryId)).limit(1);
  return entry ?? null;
}
