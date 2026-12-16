"use server";
import { count, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "@/lib/zod";
import { db } from "@/db";
import { capitalHolders, expenseCategories, ledgerEntries } from "@/db/schema";
import { requireAdmin } from "@/lib/admin/session";
import { validationFailure, type ActionResult } from "@/lib/admin/schema";
import { isAccountingEnabled } from "./availability";
import { ensureDefaultMoneyAccounts } from "./accounts";
import { ownershipProblem } from "./distribution";
import {
  postEntry,
  postDistribution as postDistributionEntries,
  postStockPurchase,
  moveGoLiveDate as moveGoLiveDateEntry,
  startBooks,
  voidEntry,
  getEntry,
} from "./ledger";
import { getGoLiveDate } from "./settings";
import { recordProfitShare, shareEffectiveDate, todayInDhaka } from "./shares";
import {
  correctLineCost,
  getUnreconciledSummary,
  reconcileOrderBooksInTransaction,
} from "./orders";
import {
  costCorrectionInputSchema,
  distributionInputSchema,
  expenseCategoryInputSchema,
  expenseInputSchema,
  goLiveDateInputSchema,
  holderMovementInputSchema,
  holdersInputSchema,
  idListSchema,
  ledgerIdSchema,
  openingSetupSchema,
  stockPurchaseInputSchema,
} from "./schema";

/**
 * Expense writes. Every action is admin-guarded, validates its own arguments and
 * returns a safe message; amounts and dates live in the ledger module.
 */

const disabled: ActionResult = { ok: false, message: "Accounting is switched off for this store." };
const invalidRequest: ActionResult = { ok: false, message: "Invalid request." };
const notStarted: ActionResult = {
  ok: false,
  message: "The books have not started. Set a go-live date and opening position first.",
};

function failure(error: unknown): ActionResult {
  if (error instanceof z.ZodError) return validationFailure(error);
  const message = error instanceof Error ? error.message : "";
  return {
    ok: false,
    message:
      /^(Entries cannot|Money account|No active|Add a money account|Holder|Expense category|Order not found|Order line not found|Only delivered order lines|This line already has a frozen cost|This line was already corrected|The delivery date is missing|The corrected cost is too large|A correction needs an actor|A \w+ entry cannot|Ledger entry|This entry|A reversal|The active holders|At least one holder|Active holders|Ownership|Every paid holder|Every existing holder|Some holders|Each money account|Each holder|The distribution|Each distribution|A distribution|The ledger already has entries|The books have already started|The books have not started|The go-live date cannot move)/.test(
        message,
      )
        ? message
        : "Unable to save. Check the details and try again.",
  };
}

function refresh() {
  revalidatePath("/admin/expenses");
}

export async function createExpense(input: unknown): Promise<ActionResult> {
  const user = await requireAdmin();
  if (!isAccountingEnabled()) return disabled;
  if (!(await getGoLiveDate())) return notStarted;
  const parsed = expenseInputSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  try {
    const note = [parsed.data.note, parsed.data.receipt && `Receipt: ${parsed.data.receipt}`]
      .filter(Boolean)
      .join("\n");
    const entry = await postEntry({
      occurredAt: parsed.data.occurredAt,
      kind: "expense",
      direction: "out",
      amount: parsed.data.amount,
      moneyAccountId: parsed.data.moneyAccountId,
      expenseCategoryId: parsed.data.expenseCategoryId,
      note: note || undefined,
      actor: user.id,
    });
    refresh();
    return { ok: true, message: "Expense recorded.", id: entry.id };
  } catch (error) {
    return failure(error);
  }
}

export async function voidExpense(id: string): Promise<ActionResult> {
  const user = await requireAdmin();
  if (!isAccountingEnabled()) return disabled;
  if (!ledgerIdSchema.safeParse(id).success) return invalidRequest;
  try {
    const entry = await getEntry(id);
    if (!entry || entry.kind !== "expense") return { ok: false, message: "Expense not found." };
    await voidEntry(id, { actor: user.id });
    refresh();
    return { ok: true, message: "Expense voided. Both rows stay in the history." };
  } catch (error) {
    return failure(error);
  }
}

export async function createStockPurchase(input: unknown): Promise<ActionResult> {
  const user = await requireAdmin();
  if (!isAccountingEnabled()) return disabled;
  if (!(await getGoLiveDate())) return notStarted;
  const parsed = stockPurchaseInputSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  try {
    const entry = await postStockPurchase({ ...parsed.data, actor: user.id });
    refresh();
    refreshBooks();
    return { ok: true, message: "Stock purchase recorded. Cash left the wallet; stock value rose.", id: entry.id };
  } catch (error) {
    return failure(error);
  }
}

export async function correctOrderCost(input: unknown): Promise<ActionResult> {
  const user = await requireAdmin();
  if (!isAccountingEnabled()) return disabled;
  const parsed = costCorrectionInputSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  try {
    const result = await correctLineCost({ ...parsed.data, actor: user.id });
    revalidatePath("/admin/books");
    revalidatePath(`/admin/orders/${result.orderId}`);
    return {
      ok: true,
      message: "Cost corrected and the missing cost of goods posted at the delivery date.",
      id: result.ledgerEntryId ?? undefined,
    };
  } catch (error) {
    return failure(error);
  }
}

export async function saveExpenseCategory(
  id: string | undefined,
  input: unknown,
): Promise<ActionResult> {
  await requireAdmin();
  if (!isAccountingEnabled()) return disabled;
  if (id !== undefined && !ledgerIdSchema.safeParse(id).success) return invalidRequest;
  const parsed = expenseCategoryInputSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  try {
    if (id) {
      const [saved] = await db
        .update(expenseCategories)
        .set({
          name: parsed.data.name,
          ...(parsed.data.isActive === undefined ? {} : { isActive: parsed.data.isActive }),
          ...(parsed.data.isOverhead === undefined ? {} : { isOverhead: parsed.data.isOverhead }),
        })
        .where(eq(expenseCategories.id, id))
        .returning({ id: expenseCategories.id });
      if (!saved) return { ok: false, message: "Category not found." };
      refresh();
      return { ok: true, message: "Category saved.", id: saved.id };
    }
    const [next] = await db
      .select({ sortOrder: sql<number>`coalesce(max(${expenseCategories.sortOrder}), 0)::int` })
      .from(expenseCategories);
    const [saved] = await db
      .insert(expenseCategories)
      .values({
        name: parsed.data.name,
        sortOrder: Number(next?.sortOrder ?? 0) + 1,
        isActive: parsed.data.isActive ?? true,
        isOverhead: parsed.data.isOverhead ?? true,
      })
      .returning({ id: expenseCategories.id });
    refresh();
    return { ok: true, message: "Category added.", id: saved.id };
  } catch (error) {
    if (error instanceof Error && /unique|duplicate/i.test(error.message))
      return { ok: false, message: "A category with that name already exists." };
    return failure(error);
  }
}

export async function setExpenseCategoryActive(id: string, isActive: boolean): Promise<ActionResult> {
  await requireAdmin();
  if (!isAccountingEnabled()) return disabled;
  if (!ledgerIdSchema.safeParse(id).success || typeof isActive !== "boolean") return invalidRequest;
  try {
    const [saved] = await db
      .update(expenseCategories)
      .set({ isActive })
      .where(eq(expenseCategories.id, id))
      .returning({ id: expenseCategories.id });
    if (!saved) return { ok: false, message: "Category not found." };
    refresh();
    return { ok: true, message: isActive ? "Category switched on." : "Category switched off. History stays readable." };
  } catch (error) {
    return failure(error);
  }
}

export async function deleteExpenseCategory(id: string): Promise<ActionResult> {
  await requireAdmin();
  if (!isAccountingEnabled()) return disabled;
  if (!ledgerIdSchema.safeParse(id).success) return invalidRequest;
  try {
    const [used] = await db
      .select({ count: count() })
      .from(ledgerEntries)
      .where(eq(ledgerEntries.expenseCategoryId, id));
    if (used.count)
      return {
        ok: false,
        message: `This category is used by ${used.count} ${used.count === 1 ? "entry" : "entries"}. Switch it off instead.`,
      };
    const [removed] = await db
      .delete(expenseCategories)
      .where(eq(expenseCategories.id, id))
      .returning({ id: expenseCategories.id });
    if (!removed) return { ok: false, message: "Category not found." };
    refresh();
    return { ok: true, message: "Category deleted." };
  } catch (error) {
    return failure(error);
  }
}

export async function reorderExpenseCategories(ids: unknown): Promise<ActionResult> {
  await requireAdmin();
  if (!isAccountingEnabled()) return disabled;
  const parsed = idListSchema.safeParse(ids);
  if (!parsed.success) return validationFailure(parsed.error);
  if (new Set(parsed.data).size !== parsed.data.length) return invalidRequest;
  try {
    const found = await db
      .select({ id: expenseCategories.id })
      .from(expenseCategories)
      .where(inArray(expenseCategories.id, parsed.data));
    if (found.length !== parsed.data.length) return { ok: false, message: "Some categories no longer exist." };
    await db.transaction(async (tx) => {
      for (const [index, id] of parsed.data.entries())
        await tx.update(expenseCategories).set({ sortOrder: index + 1 }).where(eq(expenseCategories.id, id));
    });
    refresh();
    return { ok: true, message: "Category order saved." };
  } catch (error) {
    return failure(error);
  }
}

function refreshHolders() {
  revalidatePath("/admin/holders", "layout");
}

/**
 * Save the whole holder set at once. Ownership is a split, so a single-row save
 * cannot move from one owner to two; validating the set in one transaction keeps
 * the 100% rule true after every write.
 */
export async function saveHolders(rows: unknown): Promise<ActionResult> {
  await requireAdmin();
  if (!isAccountingEnabled()) return disabled;
  const parsed = holdersInputSchema.safeParse(rows);
  if (!parsed.success) return validationFailure(parsed.error);
  const providedIds = parsed.data.flatMap((row) => (row.id ? [row.id] : []));
  if (new Set(providedIds).size !== providedIds.length) return invalidRequest;
  try {
    await db.transaction(async (tx) => {
      const existing = await tx
        .select({ id: capitalHolders.id, profitShareBp: capitalHolders.profitShareBp })
        .from(capitalHolders);
      const existingIds = new Set(existing.map((holder) => holder.id));
      if (providedIds.some((id) => !existingIds.has(id)))
        throw new Error("Some holders no longer exist. Reload the page.");
      if (providedIds.length !== existingIds.size)
        throw new Error("Every existing holder must be included. Reload the page.");

      const problem = ownershipProblem(parsed.data);
      if (problem) throw new Error(problem);

      const today = todayInDhaka();
      const effectiveFrom = shareEffectiveDate(await getGoLiveDate(tx), today);
      const shareBefore = new Map(existing.map((holder) => [holder.id, holder.profitShareBp]));

      for (const row of parsed.data) {
        if (row.id) {
          await tx
            .update(capitalHolders)
            .set({
              name: row.name,
              ownershipBp: row.ownershipBp,
              profitShareBp: row.profitShareBp,
              note: row.note ?? null,
              isActive: row.isActive,
            })
            .where(eq(capitalHolders.id, row.id));
          if (shareBefore.get(row.id) !== row.profitShareBp)
            await recordProfitShare(tx, row.id, row.profitShareBp, effectiveFrom);
        } else {
          const [created] = await tx
            .insert(capitalHolders)
            .values({
              name: row.name,
              ownershipBp: row.ownershipBp,
              profitShareBp: row.profitShareBp,
              note: row.note ?? null,
              isActive: row.isActive,
            })
            .returning({ id: capitalHolders.id });
          await recordProfitShare(tx, created.id, row.profitShareBp, effectiveFrom);
        }
      }
    });
    refreshHolders();
    return { ok: true, message: "Holders saved. Ownership totals 100%." };
  } catch (error) {
    return failure(error);
  }
}

export async function postHolderMovement(
  holderId: string,
  kind: "capital_contribution" | "drawing",
  input: unknown,
): Promise<ActionResult> {
  const user = await requireAdmin();
  if (!isAccountingEnabled()) return disabled;
  if (!(await getGoLiveDate())) return notStarted;
  if (!ledgerIdSchema.safeParse(holderId).success) return invalidRequest;
  if (kind !== "capital_contribution" && kind !== "drawing") return invalidRequest;
  const parsed = holderMovementInputSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  try {
    const [holder] = await db
      .select({ id: capitalHolders.id, isActive: capitalHolders.isActive })
      .from(capitalHolders)
      .where(eq(capitalHolders.id, holderId))
      .limit(1);
    if (!holder) return { ok: false, message: "Holder not found." };
    if (!holder.isActive) return { ok: false, message: "This holder is switched off. Switch them on before posting a movement." };
    const entry = await postEntry({
      occurredAt: parsed.data.occurredAt,
      kind,
      direction: kind === "capital_contribution" ? "in" : "out",
      amount: parsed.data.amount,
      moneyAccountId: parsed.data.moneyAccountId,
      holderId,
      note: parsed.data.note,
      actor: user.id,
    });
    refreshHolders();
    return {
      ok: true,
      message: kind === "capital_contribution" ? "Capital contribution recorded." : "Drawing recorded.",
      id: entry.id,
    };
  } catch (error) {
    return failure(error);
  }
}

export async function postDistribution(input: unknown): Promise<ActionResult> {
  const user = await requireAdmin();
  if (!isAccountingEnabled()) return disabled;
  if (!(await getGoLiveDate())) return notStarted;
  const parsed = distributionInputSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  const holderIds = new Set(parsed.data.allocations.map((part) => part.holderId));
  if (holderIds.size !== parsed.data.allocations.length) return invalidRequest;
  try {
    const active = await db
      .select({ id: capitalHolders.id })
      .from(capitalHolders)
      .where(eq(capitalHolders.isActive, true));
    if (active.length !== holderIds.size || active.some((holder) => !holderIds.has(holder.id)))
      return { ok: false, message: "Include every active holder in the distribution." };
    const result = await postDistributionEntries({
      occurredAt: parsed.data.occurredAt,
      moneyAccountId: parsed.data.moneyAccountId,
      total: parsed.data.total,
      allocations: parsed.data.allocations,
      note: parsed.data.note,
      actor: user.id,
    });
    refreshHolders();
    return { ok: true, message: `Distribution recorded across ${result.entries.length} ${result.entries.length === 1 ? "holder" : "holders"}.`, id: result.groupId };
  } catch (error) {
    return failure(error);
  }
}

function refreshBooks() {
  revalidatePath("/admin/books", "layout");
  revalidatePath("/admin");
}

/**
 * Recovery for a store that has not seeded yet: create the wallets implied by
 * its configured payment methods. Safe to press twice; an existing wallet wins.
 */
export async function createDefaultWallets(): Promise<ActionResult> {
  await requireAdmin();
  if (!isAccountingEnabled()) return disabled;
  if (await getGoLiveDate())
    return { ok: false, message: "The books have already started, so wallets cannot be replaced." };
  try {
    const created = await ensureDefaultMoneyAccounts();
    refreshBooks();
    return created
      ? { ok: true, message: `${created} ${created === 1 ? "wallet" : "wallets"} created from the store config.` }
      : { ok: false, message: "Wallets already exist. Reload the page to see them." };
  } catch (error) {
    return failure(error);
  }
}

/**
 * The one setup write: go-live date plus opening position, in one transaction.
 * A second save is refused by the ledger rather than duplicating opening rows.
 */
export async function setupBooks(input: unknown): Promise<ActionResult> {
  const user = await requireAdmin();
  if (!isAccountingEnabled()) return disabled;
  const parsed = openingSetupSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  try {
    const result = await startBooks({ ...parsed.data, actor: user.id });
    refreshBooks();
    return { ok: true, message: `Books started on ${result.goLiveDate}.`, id: result.goLiveDate };
  } catch (error) {
    return failure(error);
  }
}

/** Allowed only while no entry exists; otherwise the ledger refuses the move. */
export async function changeGoLiveDate(date: unknown): Promise<ActionResult> {
  await requireAdmin();
  if (!isAccountingEnabled()) return disabled;
  const parsed = goLiveDateInputSchema.safeParse(date);
  if (!parsed.success) return validationFailure(parsed.error);
  try {
    const next = await moveGoLiveDateEntry(parsed.data);
    refreshBooks();
    return { ok: true, message: `Books now begin on ${next}.`, id: next };
  } catch (error) {
    return failure(error);
  }
}

/**
 * Explicit repair for deliveries that happened while the books were not
 * recording: an order exists but its sale, cost or return rows do not. Nothing
 * is posted automatically, and a second press finds nothing to do.
 */
export async function reconcileOrderBooks(): Promise<ActionResult> {
  const user = await requireAdmin();
  if (!isAccountingEnabled()) return disabled;
  if (!(await getGoLiveDate())) return notStarted;
  try {
    const before = await getUnreconciledSummary();
    if (!before.orders)
      return { ok: true, message: "Every delivered order after go-live is already in the books." };
    const result = await db.transaction((tx) => reconcileOrderBooksInTransaction(tx, user.id));
    refreshBooks();
    revalidatePath("/admin/expenses");
    revalidatePath("/admin/holders", "layout");
    return {
      ok: true,
      message: `Reconciled ${result.orders} ${result.orders === 1 ? "order" : "orders"}. Their sales, costs and returns now appear on the dates they happened.`,
    };
  } catch (error) {
    return failure(error);
  }
}
