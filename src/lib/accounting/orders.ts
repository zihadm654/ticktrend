import { and, eq, inArray, isNull } from "drizzle-orm";
import type { DbTransaction } from "@/db";
import {
  ledgerEntries,
  moneyAccounts,
  orderItems,
  orders,
  productVariants,
} from "@/db/schema";
import { ADMIN_TIME_ZONE } from "@/lib/admin/format";
import { assertAccountingEnabled } from "./availability";
import { postEntryInTransaction } from "./ledger";
import { getGoLiveDate } from "./settings";

type OrderRow = typeof orders.$inferSelect;
type AccountKind = (typeof moneyAccounts.$inferSelect)["kind"];

/** The wallet a sale's cash lands in, by the way the customer paid. */
const PAYMENT_ACCOUNT: Record<OrderRow["paymentMethod"], AccountKind> = {
  cod: "cash",
  bkash: "bkash",
  nagad: "nagad",
};

const entryDate = (date: Date) =>
  date.toLocaleDateString("en-CA", { timeZone: ADMIN_TIME_ZONE });

/**
 * Copy today's cost onto the order lines when the order is confirmed. Later
 * cost-price edits cannot rewrite a sale's margin, and a line whose variant has
 * no cost keeps null so reports can say "unknown" rather than "zero".
 */
export async function freezeOrderCosts(
  tx: DbTransaction,
  orderId: string,
  occurredAt: Date,
): Promise<void> {
  assertAccountingEnabled();
  const items = await tx
    .select({ id: orderItems.id, variantId: orderItems.variantId })
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId));
  for (const item of items) {
    if (!item.variantId) continue;
    const [variant] = await tx
      .select({ costPrice: productVariants.costPrice })
      .from(productVariants)
      .where(eq(productVariants.id, item.variantId))
      .limit(1);
    await tx
      .update(orderItems)
      .set({ costPrice: variant?.costPrice ?? null, updatedAt: occurredAt })
      .where(eq(orderItems.id, item.id));
  }
}

async function accountFor(tx: DbTransaction, method: OrderRow["paymentMethod"]) {
  const kind = PAYMENT_ACCOUNT[method];
  const [account] = await tx
    .select({ id: moneyAccounts.id })
    .from(moneyAccounts)
    .where(and(eq(moneyAccounts.kind, kind), eq(moneyAccounts.isActive, true)))
    .limit(1);
  if (!account)
    throw new Error(`No active ${kind} money account. Add one before delivering orders.`);
  return account;
}

async function frozenCost(tx: DbTransaction, orderId: string): Promise<number> {
  const items = await tx
    .select({
      costPrice: orderItems.costPrice,
      quantity: orderItems.quantity,
    })
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId));
  return items.reduce(
    (total, item) => total + (item.costPrice === null ? 0 : item.costPrice * item.quantity),
    0,
  );
}

/** True once a live (not reversed, not voided) row of this kind exists for the order. */
async function hasLiveEntry(
  tx: DbTransaction,
  orderId: string,
  kind: "sale_collection" | "sale_return" | "cogs_return",
) {
  const [row] = await tx
    .select({ id: ledgerEntries.id })
    .from(ledgerEntries)
    .where(
      and(
        eq(ledgerEntries.orderId, orderId),
        eq(ledgerEntries.kind, kind),
        isNull(ledgerEntries.reversesId),
        isNull(ledgerEntries.voidedAt),
      ),
    )
    .limit(1);
  return Boolean(row);
}

/**
 * On delivery the cash is collected and the frozen cost is recognised. Both
 * rows carry the order and are written in the same transaction as the status
 * change. Unknown-cost lines contribute nothing to COGS; the report marks the
 * order as unknown margin instead of pretending the cost was zero.
 */
export async function postOrderDelivered(
  tx: DbTransaction,
  order: OrderRow,
  actor: string,
  occurredAt: Date,
): Promise<void> {
  assertAccountingEnabled();
  if (!(await getGoLiveDate(tx))) return;
  if (await hasLiveEntry(tx, order.id, "sale_collection")) return;

  const account = await accountFor(tx, order.paymentMethod);
  const date = entryDate(occurredAt);
  if (order.total > 0) {
    await postEntryInTransaction(tx, {
      occurredAt: date,
      kind: "sale_collection",
      direction: "in",
      amount: order.total,
      moneyAccountId: account.id,
      orderId: order.id,
      note: `Order ${order.orderNumber}`,
      actor,
    });
  }
  const cost = await frozenCost(tx, order.id);
  if (cost > 0) {
    await postEntryInTransaction(tx, {
      occurredAt: date,
      kind: "cogs",
      direction: "out",
      amount: cost,
      moneyAccountId: account.id,
      orderId: order.id,
      note: `Order ${order.orderNumber}`,
      actor,
    });
  }
}

/**
 * A return is a real event, not a void: the delivered sale and its cost are
 * reversed by `sale_return` and `cogs_return` against the same order. An order
 * returned before delivery has no sale in the books, so nothing is written.
 */
export async function postOrderReturned(
  tx: DbTransaction,
  order: OrderRow,
  actor: string,
  occurredAt: Date,
): Promise<void> {
  assertAccountingEnabled();
  const originals = await tx
    .select({
      id: ledgerEntries.id,
      kind: ledgerEntries.kind,
      amount: ledgerEntries.amount,
      moneyAccountId: ledgerEntries.moneyAccountId,
    })
    .from(ledgerEntries)
    .where(
      and(
        eq(ledgerEntries.orderId, order.id),
        inArray(ledgerEntries.kind, ["sale_collection", "cogs"]),
        isNull(ledgerEntries.reversesId),
        isNull(ledgerEntries.voidedAt),
      ),
    );
  const sale = originals.find((entry) => entry.kind === "sale_collection");
  const cost = originals.find((entry) => entry.kind === "cogs");
  if (!sale && !cost) return;

  const date = entryDate(occurredAt);
  if (sale && !(await hasLiveEntry(tx, order.id, "sale_return"))) {
    await postEntryInTransaction(tx, {
      occurredAt: date,
      kind: "sale_return",
      direction: "out",
      amount: sale.amount,
      moneyAccountId: sale.moneyAccountId,
      orderId: order.id,
      note: `Return of ${order.orderNumber}`,
      actor,
    });
  }
  if (cost && !(await hasLiveEntry(tx, order.id, "cogs_return"))) {
    await postEntryInTransaction(tx, {
      occurredAt: date,
      kind: "cogs_return",
      direction: "in",
      amount: cost.amount,
      moneyAccountId: cost.moneyAccountId,
      orderId: order.id,
      note: `Return of ${order.orderNumber}`,
      actor,
    });
  }
}
