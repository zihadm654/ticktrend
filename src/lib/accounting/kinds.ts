import type { LedgerDirection, LedgerEntryKind, MoneyAccountKind } from "@/db/schema";

/**
 * The ledger's classification. Every money figure in the accounting section is
 * derived by summing these sets, so they must stay the single definition —
 * never re-list kinds in a query.
 */

/**
 * No money moved when these rows were written: the cost of goods is recognised
 * on delivery, opening capital is the holders' claim on the position the books
 * began from, and opening stock is the value of the shelves on day one.
 */
export const NON_CASH_KINDS = ["cogs", "cogs_return", "opening_capital", "opening_stock"] as const;

/** The direction an *original* entry of each kind may take. Reversals are exempt. */
export const KIND_DIRECTIONS: Record<LedgerEntryKind, readonly LedgerDirection[]> = {
  opening_balance: ["in", "out"],
  opening_capital: ["in"],
  opening_stock: ["in"],
  sale_collection: ["in"],
  sale_return: ["out"],
  cogs: ["out"],
  cogs_return: ["in"],
  inventory_purchase: ["out"],
  expense: ["out"],
  capital_contribution: ["in"],
  drawing: ["out"],
  profit_distribution: ["out"],
  adjustment: ["in", "out"],
};

/** Money a customer paid for an order, net of returns and reversals. */
export const COLLECTION_KINDS = ["sale_collection", "sale_return"] as const;

/** The cost of watches delivered, net of returns and reversals. */
export const COGS_KINDS = ["cogs", "cogs_return"] as const;

/**
 * Stock value is built from these rows. Purchases move cash out but raise the
 * stock balance, so the signed cash direction is not the stock direction —
 * `stockDelta` is the one place that mapping lives.
 */
export const STOCK_KINDS = ["opening_stock", "inventory_purchase", "cogs", "cogs_return"] as const;

/** How one row changes stock value: purchases and returns add, COGS removes. */
export function stockDelta(
  kind: LedgerEntryKind,
  direction: LedgerDirection,
  amount: number,
): number {
  switch (kind) {
    case "opening_stock":
    case "cogs_return":
      return direction === "in" ? amount : -amount;
    case "inventory_purchase":
      return direction === "out" ? amount : -amount;
    case "cogs":
      return direction === "out" ? -amount : amount;
    default:
      return 0;
  }
}

/**
 * What trading profit is made of. Deliberately excludes opening balances,
 * supplier stock payments and every movement between the shop and its holders —
 * see docs/adr/0002-stock-purchases-are-inventory.md.
 */
export const PROFIT_KINDS = [
  ...COLLECTION_KINDS,
  ...COGS_KINDS,
  "expense",
  "adjustment",
] as const satisfies readonly LedgerEntryKind[];
export type ProfitKind = (typeof PROFIT_KINDS)[number];

/** Money between the shop and its holders, plus the opening position. Never profit. */
export const CAPITAL_KINDS = ["opening_capital", "capital_contribution", "drawing", "profit_distribution"] as const;

/** Wallet kinds as an owner says them. */
export const ACCOUNT_KIND_LABELS: Record<MoneyAccountKind, string> = {
  cash: "Cash",
  bkash: "bKash",
  nagad: "Nagad",
  bank: "Bank",
};

const NON_CASH = new Set<LedgerEntryKind>(NON_CASH_KINDS);

/** Human labels for tables and statements. */
export const KIND_LABELS: Record<LedgerEntryKind, string> = {
  opening_balance: "Opening balance",
  opening_capital: "Opening capital",
  opening_stock: "Opening stock",
  sale_collection: "Sale collection",
  sale_return: "Sale return",
  cogs: "Cost of goods",
  cogs_return: "Cost returned",
  inventory_purchase: "Stock purchase",
  expense: "Expense",
  capital_contribution: "Capital in",
  drawing: "Drawing",
  profit_distribution: "Profit distribution",
  adjustment: "Adjustment",
};

/** Only COGS rows are non-cash; the database enforces this same rule. */
export const affectsCash = (kind: LedgerEntryKind): boolean => !NON_CASH.has(kind);

export const oppositeDirection = (direction: LedgerDirection): LedgerDirection =>
  direction === "in" ? "out" : "in";

/** A movement's contribution to a sum: money in adds, money out subtracts. */
export const signedAmount = (direction: LedgerDirection, amount: number): number =>
  direction === "in" ? amount : -amount;

export function allowedDirections(kind: LedgerEntryKind): readonly LedgerDirection[] {
  return KIND_DIRECTIONS[kind];
}
