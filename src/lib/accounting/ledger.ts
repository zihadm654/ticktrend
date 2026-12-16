import { and, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { db, type DbExecutor, type DbTransaction } from "@/db";
import {
  capitalHolders,
  expenseCategories,
  holderProfitShares,
  ledgerEntries,
  moneyAccounts,
  orders,
  productVariants,
  settings,
  type LedgerEntryKind,
} from "@/db/schema";
import { CONFIRMED_OR_LATER } from "@/lib/admin/revenue";
import { createId } from "@/lib/id";
import { ADMIN_TIME_ZONE } from "@/lib/admin/format";
import { formatMoney } from "@/lib/money";
import { assertAccountingEnabled } from "./availability";
import { OPENING_CAPITAL_GROUP } from "./constants";
import { profitShareOf } from "./distribution";
import {
  affectsCash,
  allowedDirections,
  CAPITAL_KINDS,
  COGS_KINDS,
  COLLECTION_KINDS,
  oppositeDirection,
  PROFIT_KINDS,
  STOCK_KINDS,
  type ProfitKind,
} from "./kinds";
import {
  goLiveDateInputSchema,
  ledgerDate,
  ledgerEntryInputSchema,
  ledgerIdSchema,
  ledgerPeriodSchema,
  openingSetupSchema,
  stockPurchaseInputSchema,
  voidEntryInputSchema,
  type LedgerPeriod,
  type OpeningSetupInput,
  type StockPurchaseInput,
} from "./schema";
import { getGoLiveDate, GO_LIVE_SETTING_KEY } from "./settings";
import { ensureInitialShares, getShareAsOf } from "./shares";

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
  units: number;
};

function periodRange(period: LedgerPeriod) {
  return and(gte(ledgerEntries.occurredAt, period.from), lte(ledgerEntries.occurredAt, period.to));
}

/** Post exactly one entry. The only way a row enters the ledger. */
export async function postEntry(input: unknown): Promise<typeof ledgerEntries.$inferSelect> {
  return postEntryWith(db, input);
}

/** The order pipeline posts inside the status-change transaction, never beside it. */
export async function postEntryInTransaction(
  tx: DbTransaction,
  input: unknown,
): Promise<typeof ledgerEntries.$inferSelect> {
  return postEntryWith(tx, input);
}

async function postEntryWith(
  executor: DbExecutor,
  input: unknown,
): Promise<typeof ledgerEntries.$inferSelect> {
  assertAccountingEnabled();
  const entry = ledgerEntryInputSchema.parse(input);
  const directions = allowedDirections(entry.kind);
  if (!directions.includes(entry.direction))
    throw new Error(`A ${entry.kind} entry cannot move ${entry.direction}.`);

  const goLive = await getGoLiveDate(executor);
  if (goLive && entry.occurredAt < goLive)
    throw new Error(`Entries cannot be dated before the books began on ${goLive}.`);

  const [account] = await executor
    .select({ id: moneyAccounts.id, isActive: moneyAccounts.isActive })
    .from(moneyAccounts)
    .where(eq(moneyAccounts.id, entry.moneyAccountId))
    .limit(1);
  if (!account) throw new Error("Money account not found.");
  if (!account.isActive) throw new Error("Money account is inactive.");

  if (entry.holderId) {
    const [holder] = await executor
      .select({ id: capitalHolders.id })
      .from(capitalHolders)
      .where(eq(capitalHolders.id, entry.holderId))
      .limit(1);
    if (!holder) throw new Error("Holder not found.");
  }
  if (entry.expenseCategoryId) {
    const [category] = await executor
      .select({ id: expenseCategories.id })
      .from(expenseCategories)
      .where(eq(expenseCategories.id, entry.expenseCategoryId))
      .limit(1);
    if (!category) throw new Error("Expense category not found.");
  }
  if (entry.orderId) {
    const [order] = await executor.select({ id: orders.id }).from(orders).where(eq(orders.id, entry.orderId)).limit(1);
    if (!order) throw new Error("Order not found.");
  }

  const [saved] = await executor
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

export type OpeningSetupResult = {
  goLiveDate: string;
  entries: (typeof ledgerEntries.$inferSelect)[];
};

/**
 * Start the books once: write the go-live setting and the opening position in
 * one transaction. Opening balances are cash that already exists; opening
 * capital is the holders' claim on it, so it is recorded as a non-cash kind
 * rather than as a second deposit of the same money.
 */
export async function startBooks(
  input: OpeningSetupInput & { actor: string; note?: string },
): Promise<OpeningSetupResult> {
  assertAccountingEnabled();
  const { goLiveDate, openingStock, balances, capital } = openingSetupSchema.parse(input);
  const actor = ledgerEntryInputSchema.shape.actor.parse(input.actor);
  const note = ledgerEntryInputSchema.shape.note.parse(input.note);

  const accountIds = balances.map((line) => ledgerIdSchema.parse(line.moneyAccountId));
  const holderIds = capital.map((line) => ledgerIdSchema.parse(line.holderId));
  if (new Set(accountIds).size !== accountIds.length)
    throw new Error("Each money account can appear only once in the opening balances.");
  if (new Set(holderIds).size !== holderIds.length)
    throw new Error("Each holder can appear only once in the opening capital.");

  const [setting] = await db
    .select({ value: settings.value })
    .from(settings)
    .where(eq(settings.key, GO_LIVE_SETTING_KEY))
    .limit(1);
  if (setting) throw new Error("The books have already started; opening balances cannot be saved twice.");
  const [existing] = await db.select({ count: sql<string>`count(*)::int` }).from(ledgerEntries);
  if (wholeTaka(existing?.count) > 0)
    throw new Error(
      "The ledger already has entries. Set the go-live date before recording money so nothing is dated before the books began.",
    );

  const accounts = await db
    .select({ id: moneyAccounts.id, isActive: moneyAccounts.isActive })
    .from(moneyAccounts);
  if (!accounts.length) throw new Error("Add a money account before starting the books.");
  if (accountIds.some((id) => !accounts.some((account) => account.id === id)))
    throw new Error("Money account not found.");
  if (accountIds.some((id) => !accounts.find((account) => account.id === id)?.isActive))
    throw new Error("Money account is inactive.");
  if (holderIds.length) {
    const holders = await db
      .select({ id: capitalHolders.id })
      .from(capitalHolders)
      .where(inArray(capitalHolders.id, holderIds));
    if (holders.length !== holderIds.length) throw new Error("Holder not found.");
  }

  const anchor = accounts.find((account) => account.isActive)!;
  const rows: (typeof ledgerEntries.$inferInsert)[] = [];
  for (const line of balances) {
    if (line.amount === 0) continue;
    rows.push({
      occurredAt: goLiveDate,
      kind: "opening_balance",
      direction: line.amount > 0 ? "in" : "out",
      amount: Math.abs(line.amount),
      affectsCash: true,
      moneyAccountId: line.moneyAccountId,
      note: note ?? "Opening balance",
      actor,
    });
  }
  if (openingStock > 0) {
    rows.push({
      occurredAt: goLiveDate,
      kind: "opening_stock",
      direction: "in",
      amount: openingStock,
      affectsCash: false,
      // Stock is not cash, but every row names a wallet. The anchor exists only
      // to satisfy that column; reports mark the row as non-cash.
      moneyAccountId: anchor.id,
      note: note ?? "Opening stock",
      actor,
    });
  }
  for (const line of capital) {
    if (line.amount === 0) continue;
    rows.push({
      occurredAt: goLiveDate,
      kind: "opening_capital",
      direction: "in",
      amount: line.amount,
      affectsCash: false,
      // Every row names a wallet, but opening capital moves no cash. The anchor
      // exists only to satisfy that column; reports mark it as non-cash.
      moneyAccountId: anchor.id,
      holderId: line.holderId,
      groupId: OPENING_CAPITAL_GROUP,
      note: note ?? "Opening capital",
      actor,
    });
  }

  return db.transaction(async (tx) => {
    await tx.insert(settings).values({ key: GO_LIVE_SETTING_KEY, value: goLiveDate });
    await ensureInitialShares(tx, goLiveDate);
    const entries = rows.length
      ? await tx.insert(ledgerEntries).values(rows).returning()
      : [];
    return { goLiveDate, entries };
  });
}

/**
 * Move the go-live date only while the books are still empty. Once any entry
 * exists, moving it would leave history before the books began.
 */
export async function moveGoLiveDate(dateInput: unknown): Promise<string> {
  assertAccountingEnabled();
  const goLiveDate = goLiveDateInputSchema.parse(dateInput);
  const [setting] = await db
    .select({ value: settings.value })
    .from(settings)
    .where(eq(settings.key, GO_LIVE_SETTING_KEY))
    .limit(1);
  const current = goLiveDateInputSchema.safeParse(setting?.value);
  if (!current.success) throw new Error("The books have not started yet.");
  if (current.data === goLiveDate) return goLiveDate;

  const [existing] = await db.select({ count: sql<string>`count(*)::int` }).from(ledgerEntries);
  const count = wholeTaka(existing?.count);
  if (count > 0)
    throw new Error(
      `The go-live date cannot move: ${count} ledger ${count === 1 ? "entry" : "entries"} already exist, and moving it would leave history before the books began. History is never rewritten.`,
    );
  await db.transaction(async (tx) => {
    await tx.update(settings).set({ value: goLiveDate }).where(eq(settings.key, GO_LIVE_SETTING_KEY));
    // The books are still empty, so the initial share entries move with them.
    await tx
      .update(holderProfitShares)
      .set({ effectiveFrom: goLiveDate })
      .where(eq(holderProfitShares.effectiveFrom, current.data));
  });
  return goLiveDate;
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
      units: sql<string>`coalesce(sum(${productVariants.stockQuantity}), 0)::bigint`,
    })
    .from(productVariants);
  return { value: wholeTaka(row?.value), units: wholeTaka(row?.units) };
}

/**
 * A supplier payment: cash leaves a wallet and stock value rises. It is not an
 * expense, so it never touches trading profit — see ADR-0002.
 */
export async function postStockPurchase(
  input: StockPurchaseInput & { actor: string },
): Promise<typeof ledgerEntries.$inferSelect> {
  assertAccountingEnabled();
  const parsed = stockPurchaseInputSchema.parse(input);
  return postEntry({
    ...parsed,
    kind: "inventory_purchase",
    direction: "out",
    actor: input.actor,
  });
}

/**
 * Stock value per the books: opening stock plus purchases, minus the cost of
 * goods delivered, plus the cost of restocked returns. Purchases are money out
 * but stock in, so the mapping is explicit rather than the cash sign.
 */
export async function getLedgerStockValue(): Promise<number> {
  assertAccountingEnabled();
  const [row] = await db
    .select({
      value: sql<string>`coalesce(sum(case
        when ${ledgerEntries.kind} in ('opening_stock', 'cogs_return')
          then (case when ${ledgerEntries.direction} = 'in' then ${ledgerEntries.amount} else -${ledgerEntries.amount} end)
        when ${ledgerEntries.kind} = 'inventory_purchase'
          then (case when ${ledgerEntries.direction} = 'out' then ${ledgerEntries.amount} else -${ledgerEntries.amount} end)
        when ${ledgerEntries.kind} = 'cogs'
          then (case when ${ledgerEntries.direction} = 'out' then -${ledgerEntries.amount} else ${ledgerEntries.amount} end)
        else 0 end), 0)::bigint`,
    })
    .from(ledgerEntries)
    .where(inArray(ledgerEntries.kind, [...STOCK_KINDS]));
  return wholeTaka(row?.value);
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

export type DistributionAllocation = { holderId: string; amount: number };

/**
 * One distribution event: a row per paid holder, all sharing a group id, posted
 * only when the parts add up to the total. Individual parts are chosen by the
 * caller (which uses `splitByProfitShare`) and validated here.
 */
export async function postDistribution(input: {
  occurredAt: string;
  moneyAccountId: string;
  total: number;
  allocations: DistributionAllocation[];
  note?: string;
  actor: string;
}): Promise<{ groupId: string; entries: (typeof ledgerEntries.$inferSelect)[] }> {
  assertAccountingEnabled();
  const occurredAt = ledgerEntryInputSchema.shape.occurredAt.parse(input.occurredAt);
  const moneyAccountId = ledgerIdSchema.parse(input.moneyAccountId);
  if (!Number.isSafeInteger(input.total) || input.total <= 0)
    throw new Error("The distribution total must be a positive integer.");
  if (!input.allocations.length) throw new Error("A distribution needs at least one holder.");
  const ids = input.allocations.map((part) => ledgerIdSchema.parse(part.holderId));
  if (new Set(ids).size !== ids.length) throw new Error("Each holder can appear only once in a distribution.");
  let sum = 0;
  for (const part of input.allocations) {
    if (!Number.isSafeInteger(part.amount) || part.amount < 0)
      throw new Error("Each distribution part must be a non-negative integer.");
    sum += part.amount;
  }
  if (sum !== input.total) throw new Error("The distribution parts must add up to the total.");

  const goLive = await getGoLiveDate();
  if (goLive && occurredAt < goLive)
    throw new Error(`Entries cannot be dated before the books began on ${goLive}.`);
  const [account] = await db
    .select({ isActive: moneyAccounts.isActive })
    .from(moneyAccounts)
    .where(eq(moneyAccounts.id, moneyAccountId))
    .limit(1);
  if (!account) throw new Error("Money account not found.");
  if (!account.isActive) throw new Error("Money account is inactive.");

  const holders = await db
    .select({ id: capitalHolders.id })
    .from(capitalHolders)
    .where(and(inArray(capitalHolders.id, ids), eq(capitalHolders.isActive, true)));
  if (holders.length !== ids.length) throw new Error("Every paid holder must be active.");

  const groupId = createId();
  const entries = await db.transaction(async (tx) => {
    // Read retained profit and write the parts in one transaction, so a
    // concurrent write cannot make this check stale. A distribution may not
    // pay out more profit than the shop had retained by this date.
    const available = await retainedProfitUpTo(tx, occurredAt);
    if (input.total > available)
      throw new Error(
        `The distribution cannot exceed the available retained profit of ${formatMoney(available)} on ${occurredAt}.`,
      );
    const saved: (typeof ledgerEntries.$inferSelect)[] = [];
    for (const part of input.allocations) {
      if (part.amount === 0) continue;
      const [entry] = await tx
        .insert(ledgerEntries)
        .values({
          occurredAt,
          kind: "profit_distribution",
          direction: "out",
          amount: part.amount,
          affectsCash: true,
          moneyAccountId,
          holderId: part.holderId,
          groupId,
          note: input.note ?? null,
          actor: input.actor,
        })
        .returning();
      saved.push(entry);
    }
    return saved;
  });
  return { groupId, entries };
}

/**
 * Cumulative trading profit minus distributions paid, never posted as a row.
 * Pass a date to stop the figure at a statement's end, and an executor to read
 * the same figure inside a transaction.
 */
export async function getRetainedProfit(to?: unknown, executor: DbExecutor = db): Promise<number> {
  assertAccountingEnabled();
  const end = to === undefined ? null : ledgerDate.parse(to);
  return retainedProfitUpTo(executor, end);
}

async function retainedProfitUpTo(executor: DbExecutor, end: string | null): Promise<number> {
  const [row] = await executor
    .select({ total: signedTotal })
    .from(ledgerEntries)
    .where(
      and(
        inArray(ledgerEntries.kind, [...PROFIT_KINDS, "profit_distribution"]),
        end ? lte(ledgerEntries.occurredAt, end) : undefined,
      ),
    );
  return wholeTaka(row?.total);
}

export type LifetimeProfit = {
  /** All-time trading profit before distributions. */
  tradingProfit: number;
  /** All-time profit distributions, as a positive amount paid out. */
  distributions: number;
  /** Trading profit minus distributions. */
  retainedProfit: number;
};

/** The all-time profit chain shown on the books and the holders page. */
export async function getLifetimeProfit(executor: DbExecutor = db): Promise<LifetimeProfit> {
  assertAccountingEnabled();
  const rows = await executor
    .select({ kind: ledgerEntries.kind, total: signedTotal })
    .from(ledgerEntries)
    .where(inArray(ledgerEntries.kind, [...PROFIT_KINDS, "profit_distribution"]))
    .groupBy(ledgerEntries.kind);
  const byKind = new Map(rows.map((row) => [row.kind, wholeTaka(row.total)]));
  const tradingProfit = PROFIT_KINDS.reduce((total, kind) => total + (byKind.get(kind) ?? 0), 0);
  const distributions = 0 - (byKind.get("profit_distribution") ?? 0);
  return { tradingProfit, distributions, retainedProfit: tradingProfit - distributions };
}

export type HolderPosition = {
  holder: typeof capitalHolders.$inferSelect;
  /** Capital put in at go-live, separated from later contributions. */
  openingContribution: number;
  /** All capital contributions, including the opening one. */
  contributions: number;
  /** Lifetime drawings, reported as a positive amount taken out. */
  drawings: number;
  /** Lifetime distributions, reported as a positive amount taken out. */
  distributions: number;
  /** Opening + later contributions − drawings − distributions. */
  capital: number;
  retainedProfit: number;
  /** Their share of retained profit; computed, never a ledger entry. */
  profitShareOfRetained: number;
};

export type HolderShareView = {
  holder: typeof capitalHolders.$inferSelect;
  /** Their share of the shop's retained profit; computed, never posted. */
  profitShareOfRetained: number;
};

/** Active holders and their computed share of retained profit, for the books page. */
export async function listHolderShares(): Promise<HolderShareView[]> {
  assertAccountingEnabled();
  const [retainedProfit, holders] = await Promise.all([
    getRetainedProfit(),
    db.select().from(capitalHolders).where(eq(capitalHolders.isActive, true)).orderBy(capitalHolders.name),
  ]);
  return holders.map((holder) => ({
    holder,
    profitShareOfRetained: profitShareOf(retainedProfit, holder.profitShareBp),
  }));
}

export async function getHolderPosition(holderId: string): Promise<HolderPosition | null> {
  assertAccountingEnabled();
  const id = ledgerIdSchema.parse(holderId);
  const [holder] = await db.select().from(capitalHolders).where(eq(capitalHolders.id, id)).limit(1);
  if (!holder) return null;

  const signed = (kind: "opening_capital" | "capital_contribution" | "drawing" | "profit_distribution") =>
    sql<string>`coalesce(sum(case when ${ledgerEntries.kind} = ${kind} then (case when ${ledgerEntries.direction} = 'in' then ${ledgerEntries.amount} else -${ledgerEntries.amount} end) else 0 end), 0)::bigint`;
  const [sums] = await db
    .select({
      opening: signed("opening_capital"),
      laterContributions: signed("capital_contribution"),
      drawings: signed("drawing"),
      distributions: signed("profit_distribution"),
    })
    .from(ledgerEntries)
    .where(eq(ledgerEntries.holderId, id));

  const openingContribution = wholeTaka(sums?.opening);
  const contributions = openingContribution + wholeTaka(sums?.laterContributions);
  const drawings = 0 - wholeTaka(sums?.drawings);
  const distributions = 0 - wholeTaka(sums?.distributions);
  const retainedProfit = await getRetainedProfit();
  return {
    holder,
    openingContribution,
    contributions,
    drawings,
    distributions,
    capital: contributions - drawings - distributions,
    retainedProfit,
    profitShareOfRetained: profitShareOf(retainedProfit, holder.profitShareBp),
  };
}

export type HolderStatement = {
  holder: typeof capitalHolders.$inferSelect;
  period: LedgerPeriod;
  /** Capital brought forward: everything before the period plus go-live capital. */
  openingCapital: number;
  /** Capital paid in during the period. */
  contributions: number;
  /** Money taken out as capital during the period, as a positive amount. */
  drawings: number;
  /** Profit paid out during the period, as a positive amount and kept apart from drawings. */
  distributions: number;
  /** Opening + contributions − drawings − distributions. */
  closingCapital: number;
  /** The shop's retained profit up to the statement's end. */
  retainedProfit: number;
  /** The share in force at the statement's end, not necessarily today's share. */
  profitShareBp: number;
  /** When that share took effect; null when no dated history applied. */
  profitShareEffectiveFrom: string | null;
  /** Their share of that retained profit; computed, never a payment. */
  profitShareOfRetained: number;
  movements: LedgerEntryView[];
};

/**
 * A printable statement of one holder's capital over a date range. The range
 * gives the printed page an identity; the closing figure is still the running
 * capital at its end, never a slice with earlier movements ignored.
 */
export async function getHolderStatement(holderId: string, periodInput: unknown): Promise<HolderStatement | null> {
  assertAccountingEnabled();
  const id = ledgerIdSchema.parse(holderId);
  const period = ledgerPeriodSchema.parse(periodInput);
  const [holder] = await db.select().from(capitalHolders).where(eq(capitalHolders.id, id)).limit(1);
  if (!holder) return null;
  const share = await getShareAsOf(db, holder, period.to);

  const signedKind = (kind: "capital_contribution" | "drawing" | "profit_distribution") =>
    sql<string>`coalesce(sum(case when ${ledgerEntries.kind} = ${kind} then (case when ${ledgerEntries.direction} = 'in' then ${ledgerEntries.amount} else -${ledgerEntries.amount} end) else 0 end), 0)::bigint`;

  const [[closingRow], [periodRow], retainedProfit] = await Promise.all([
    db
      .select({ closing: signedTotal })
      .from(ledgerEntries)
      .where(
        and(
          eq(ledgerEntries.holderId, id),
          inArray(ledgerEntries.kind, [...CAPITAL_KINDS]),
          lte(ledgerEntries.occurredAt, period.to),
        ),
      ),
    db
      .select({
        contributions: signedKind("capital_contribution"),
        drawings: signedKind("drawing"),
        distributions: signedKind("profit_distribution"),
      })
      .from(ledgerEntries)
      .where(and(eq(ledgerEntries.holderId, id), periodRange(period))),
    getRetainedProfit(period.to),
  ]);

  const contributions = wholeTaka(periodRow?.contributions);
  const drawings = 0 - wholeTaka(periodRow?.drawings);
  const distributions = 0 - wholeTaka(periodRow?.distributions);
  const closingCapital = wholeTaka(closingRow?.closing);
  const movements = await listEntries({ holderId: id, period, kinds: CAPITAL_KINDS, limit: 200 });

  return {
    holder,
    period,
    openingCapital: closingCapital - contributions + drawings + distributions,
    contributions,
    drawings,
    distributions,
    closingCapital,
    retainedProfit,
    profitShareBp: share.profitShareBp,
    profitShareEffectiveFrom: share.effectiveFrom,
    profitShareOfRetained: profitShareOf(retainedProfit, share.profitShareBp),
    movements: movements.entries,
  };
}
