import { z } from "@/lib/zod";
import { ledgerDirection, ledgerEntryKind, moneyAccountKind } from "@/db/schema";

const id = z.string().trim().min(1).max(64);
/** Calendar date in the store's operating timezone, never a timestamp. */
export const ledgerDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");

export const ledgerIdSchema = id;

/** Every argument of a ledger write is client-controlled, typed signatures notwithstanding. */
export const ledgerEntryInputSchema = z.object({
  occurredAt: ledgerDate,
  kind: z.enum(ledgerEntryKind.enumValues),
  direction: z.enum(ledgerDirection.enumValues),
  amount: z.int().positive().max(2_147_483_647),
  moneyAccountId: id,
  holderId: id.optional(),
  orderId: id.optional(),
  expenseCategoryId: id.optional(),
  groupId: id.optional(),
  note: z.string().trim().max(1000).optional(),
  actor: z.string().trim().min(1).max(200),
});
export type LedgerEntryInput = z.infer<typeof ledgerEntryInputSchema>;

export const voidEntryInputSchema = z.object({
  actor: z.string().trim().min(1).max(200),
  reason: z.string().trim().max(500).optional(),
});
export type VoidEntryInput = z.infer<typeof voidEntryInputSchema>;

export const ledgerPeriodSchema = z
  .object({
    from: ledgerDate,
    to: ledgerDate,
  })
  .refine((period) => period.from <= period.to, {
    message: "The start date must not be after the end date.",
  });
export type LedgerPeriod = z.infer<typeof ledgerPeriodSchema>;

export const moneyAccountInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  kind: z.enum(moneyAccountKind.enumValues),
  isActive: z.boolean().default(true),
});

/** Amounts are whole currency units (taka for this store), stored as minor units. */
export const expenseInputSchema = z.object({
  occurredAt: ledgerDate,
  expenseCategoryId: id,
  moneyAccountId: id,
  amount: z.int().positive().max(2_147_483_647),
  note: z.string().trim().max(1000).optional(),
  receipt: z.string().trim().max(300).optional(),
});
export type ExpenseInput = z.infer<typeof expenseInputSchema>;

/** A supplier payment that raises stock value instead of being an expense. */
export const stockPurchaseInputSchema = z.object({
  occurredAt: ledgerDate,
  moneyAccountId: id,
  amount: z.int().positive().max(2_147_483_647),
  note: z.string().trim().max(1000).optional(),
});
export type StockPurchaseInput = z.infer<typeof stockPurchaseInputSchema>;

export const expenseCategoryInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  isActive: z.boolean().optional(),
  isOverhead: z.boolean().optional(),
});
export type ExpenseCategoryInput = z.infer<typeof expenseCategoryInputSchema>;

export const costCorrectionInputSchema = z.object({
  lineId: id,
  costPrice: z.int().min(0).max(2_147_483_647),
  note: z.string().trim().max(500).optional(),
});
export type CostCorrectionInput = z.infer<typeof costCorrectionInputSchema>;

export const idListSchema = z.array(id).min(1).max(200);

export const holderInputSchema = z.object({
  id: id.optional(),
  name: z.string().trim().min(1).max(120),
  ownershipBp: z.int().min(0).max(10_000),
  profitShareBp: z.int().min(0).max(10_000),
  note: z.string().trim().max(500).optional(),
  isActive: z.boolean(),
});
export type HolderInput = z.infer<typeof holderInputSchema>;

export const holdersInputSchema = z.array(holderInputSchema).min(1).max(20);

export const holderMovementInputSchema = z.object({
  occurredAt: ledgerDate,
  moneyAccountId: id,
  amount: z.int().positive().max(2_147_483_647),
  note: z.string().trim().max(1000).optional(),
});
export type HolderMovementInput = z.infer<typeof holderMovementInputSchema>;

/** The setup form: one line per money account and one opening capital per holder. */
export const openingSetupSchema = z.object({
  goLiveDate: ledgerDate,
  /** Value of the shelves on day one. Not cash; it sits beside opening capital. */
  openingStock: z.int().min(0).max(2_147_483_647).default(0),
  balances: z
    .array(
      z.object({
        moneyAccountId: id,
        /** Negative is allowed: a wallet can start overdrawn. Zero creates no row. */
        amount: z.int().min(-2_147_483_647).max(2_147_483_647),
      }),
    )
    .max(50),
  capital: z
    .array(
      z.object({
        holderId: id,
        amount: z.int().min(0).max(2_147_483_647),
      }),
    )
    .max(50),
});
export type OpeningSetupInput = z.infer<typeof openingSetupSchema>;

export const goLiveDateInputSchema = ledgerDate;

export const distributionInputSchema = z.object({
  occurredAt: ledgerDate,
  moneyAccountId: id,
  total: z.int().positive().max(2_147_483_647),
  note: z.string().trim().max(1000).optional(),
  allocations: z
    .array(z.object({ holderId: id, amount: z.int().min(0).max(2_147_483_647) }))
    .min(1)
    .max(20),
});
export type DistributionInput = z.infer<typeof distributionInputSchema>;
