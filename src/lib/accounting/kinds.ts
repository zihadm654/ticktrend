import type { LedgerDirection, LedgerEntryKind } from "@/db/schema";

/**
 * The ledger's classification. Every money figure in the accounting section is
 * derived by summing these sets, so they must stay the single definition —
 * never re-list kinds in a query.
 */

/** Cost of goods is recognised without money moving. */
export const NON_CASH_KINDS = ["cogs", "cogs_return"] as const;

/** The direction an *original* entry of each kind may take. Reversals are exempt. */
export const KIND_DIRECTIONS: Record<LedgerEntryKind, readonly LedgerDirection[]> = {
  opening_balance: ["in", "out"],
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

/** Money between the shop and its holders. Never profit. */
export const CAPITAL_KINDS = ["capital_contribution", "drawing", "profit_distribution"] as const;

const NON_CASH = new Set<LedgerEntryKind>(NON_CASH_KINDS);

/** Human labels for tables and statements. */
export const KIND_LABELS: Record<LedgerEntryKind, string> = {
  opening_balance: "Opening balance",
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
