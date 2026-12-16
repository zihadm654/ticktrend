import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, type DbExecutor, type DbTransaction } from "@/db";
import {
  ledgerEntries,
  moneyAccounts,
  orderEvents,
  orderItems,
  orders,
  productVariants,
} from "@/db/schema";
import { ADMIN_TIME_ZONE } from "@/lib/admin/format";
import { assertAccountingEnabled } from "./availability";
import { postEntryInTransaction } from "./ledger";
import { getGoLiveDate } from "./settings";

const DHAKA = sql.raw(`'${ADMIN_TIME_ZONE}'`);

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
 * Copy today's cost onto the order lines when the order is confirmed. A cost is
 * required on every option, so confirmation refuses an uncosted line instead of
 * freezing an unknown margin; later cost-price edits cannot rewrite a sale.
 */
export async function freezeOrderCosts(
  tx: DbTransaction,
  orderId: string,
  occurredAt: Date,
): Promise<void> {
  assertAccountingEnabled();
  const items = await tx
    .select({
      id: orderItems.id,
      variantId: orderItems.variantId,
      productName: orderItems.productName,
      variantLabel: orderItems.variantLabel,
    })
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId));
  const costs: { id: string; costPrice: number }[] = [];
  for (const item of items) {
    if (!item.variantId) continue;
    const [variant] = await tx
      .select({ costPrice: productVariants.costPrice })
      .from(productVariants)
      .where(eq(productVariants.id, item.variantId))
      .limit(1);
    if (variant?.costPrice === null || variant?.costPrice === undefined)
      throw new Error(
        `Cannot confirm: ${item.productName} (${item.variantLabel}) has no purchase cost. Enter the option cost first.`,
      );
    costs.push({ id: item.id, costPrice: variant.costPrice });
  }
  for (const cost of costs)
    await tx
      .update(orderItems)
      .set({ costPrice: cost.costPrice, updatedAt: occurredAt })
      .where(eq(orderItems.id, cost.id));
}

export async function paymentAccountFor(tx: DbTransaction, method: OrderRow["paymentMethod"]) {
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

async function frozenCost(executor: DbExecutor, orderId: string): Promise<number> {
  const items = await executor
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
async function liveKinds(
  executor: DbExecutor,
  orderId: string,
): Promise<Set<(typeof ledgerEntries.$inferSelect)["kind"]>> {
  const rows = await executor
    .select({ kind: ledgerEntries.kind })
    .from(ledgerEntries)
    .where(
      and(
        eq(ledgerEntries.orderId, orderId),
        isNull(ledgerEntries.reversesId),
        isNull(ledgerEntries.voidedAt),
      ),
    );
  return new Set(rows.map((row) => row.kind));
}

async function hasLiveEntry(
  executor: DbExecutor,
  orderId: string,
  kind: (typeof ledgerEntries.$inferSelect)["kind"],
) {
  const [row] = await executor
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

export type DeliveryPosting = { collections: number; cogs: number };
export type ReturnPosting = { saleReturns: number; cogsReturns: number };

/**
 * On delivery the cash is collected and the frozen cost is recognised. Both
 * rows carry the order and are written in the same transaction as the status
 * change. Each kind is checked independently so a partially posted order can be
 * completed without duplicating the row that already exists. New deliveries are
 * fully costed; a legacy line with no frozen cost contributes nothing here and
 * stays in the correction queue instead of being valued at zero.
 */
export async function postOrderDelivered(
  tx: DbTransaction,
  order: OrderRow,
  actor: string,
  occurredAt: Date,
): Promise<DeliveryPosting> {
  assertAccountingEnabled();
  if (!(await getGoLiveDate(tx))) return { collections: 0, cogs: 0 };

  const live = await liveKinds(tx, order.id);
  const needsCollection = order.total > 0 && !live.has("sale_collection");
  const cost = await frozenCost(tx, order.id);
  const needsCogs = cost > 0 && !live.has("cogs");
  if (!needsCollection && !needsCogs) return { collections: 0, cogs: 0 };

  const account = await paymentAccountFor(tx, order.paymentMethod);
  const date = entryDate(occurredAt);
  if (needsCollection) {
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
  if (needsCogs) {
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
  return { collections: needsCollection ? 1 : 0, cogs: needsCogs ? 1 : 0 };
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
): Promise<ReturnPosting> {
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
  if (!sale && !cost) return { saleReturns: 0, cogsReturns: 0 };

  const date = entryDate(occurredAt);
  let saleReturns = 0;
  let cogsReturns = 0;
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
    saleReturns += 1;
  }
  if (cost && !(await hasLiveEntry(tx, order.id, "cogs_return"))) {
    // A corrected historical line adds its own COGS row, so reverse every live
    // COGS entry in one return rather than only the first.
    const costTotal = originals
      .filter((entry) => entry.kind === "cogs")
      .reduce((total, entry) => total + entry.amount, 0);
    await postEntryInTransaction(tx, {
      occurredAt: date,
      kind: "cogs_return",
      direction: "in",
      amount: costTotal,
      moneyAccountId: cost.moneyAccountId,
      orderId: order.id,
      note: `Return of ${order.orderNumber}`,
      actor,
    });
    cogsReturns += 1;
  }
  return { saleReturns, cogsReturns };
}

type MissingOrderRows = {
  sale: boolean;
  cogs: boolean;
  saleReturn: boolean;
  cogsReturn: boolean;
};

export type UnreconciledOrder = {
  order: OrderRow;
  deliveredAt: string;
  returnedAt: string | null;
  missing: MissingOrderRows;
};

export type ReconcileResult = {
  /** Orders that had at least one missing row and were repaired. */
  orders: number;
  collections: number;
  cogs: number;
  /** Orders where a return row was posted. */
  returns: number;
};

async function planOrder(
  executor: DbExecutor,
  order: OrderRow,
  deliveredAt: string,
  returnedAt: string | null,
): Promise<UnreconciledOrder | null> {
  const [live, cost] = await Promise.all([liveKinds(executor, order.id), frozenCost(executor, order.id)]);
  const returned = returnedAt !== null || order.status === "returned";
  const missing: MissingOrderRows = {
    sale: order.total > 0 && !live.has("sale_collection"),
    cogs: cost > 0 && !live.has("cogs"),
    saleReturn: returned && order.total > 0 && !live.has("sale_return"),
    cogsReturn: returned && cost > 0 && !live.has("cogs_return"),
  };
  if (!missing.sale && !missing.cogs && !missing.saleReturn && !missing.cogsReturn) return null;
  return { order, deliveredAt, returnedAt, missing };
}

/**
 * Delivered orders whose ledger rows never arrived, usually because they were
 * delivered before the books started or while accounting was off. Only the
 * explicit reconciliation action may repair them; starting the books never
 * backfills silently.
 */
export async function getUnreconciledOrders(executor: DbExecutor = db): Promise<UnreconciledOrder[]> {
  assertAccountingEnabled();
  const goLive = await getGoLiveDate(executor);
  if (!goLive) return [];

  const delivered = await executor
    .select({
      order: orders,
      deliveredAt: sql<string>`(${orderEvents.createdAt} at time zone ${DHAKA})::date`,
    })
    .from(orderEvents)
    .innerJoin(orders, eq(orders.id, orderEvents.orderId))
    .where(
      and(
        eq(orderEvents.type, "status_change"),
        eq(orderEvents.toStatus, "delivered"),
        sql`(${orderEvents.createdAt} at time zone ${DHAKA})::date >= ${goLive}`,
      ),
    )
    .orderBy(orderEvents.createdAt);

  const plans: UnreconciledOrder[] = [];
  const seen = new Set<string>();
  for (const row of delivered) {
    if (seen.has(row.order.id)) continue;
    seen.add(row.order.id);
    const [returned] = await executor
      .select({ at: sql<string>`(${orderEvents.createdAt} at time zone ${DHAKA})::date` })
      .from(orderEvents)
      .where(
        and(
          eq(orderEvents.orderId, row.order.id),
          eq(orderEvents.type, "status_change"),
          eq(orderEvents.toStatus, "returned"),
          sql`(${orderEvents.createdAt} at time zone ${DHAKA})::date >= ${row.deliveredAt}`,
        ),
      )
      .orderBy(orderEvents.createdAt)
      .limit(1);
    const returnedAt =
      returned?.at ?? (row.order.status === "returned" ? entryDate(row.order.updatedAt) : null);
    const plan = await planOrder(executor, row.order, row.deliveredAt, returnedAt);
    if (plan) plans.push(plan);
  }
  return plans;
}

/** What the books page warns about: orders and sale value absent from the ledger. */
export async function getUnreconciledSummary(): Promise<{ orders: number; total: number }> {
  const rows = await getUnreconciledOrders();
  return {
    orders: rows.length,
    total: rows.reduce((sum, row) => sum + (row.missing.sale ? row.order.total : 0), 0),
  };
}

/**
 * Repair every unposted delivery in one transaction. Orders are locked and
 * re-planned before writing, so two presses cannot double-post. Rows keep their
 * original event dates and a missing frozen cost stays unknown.
 */
export async function reconcileOrderBooksInTransaction(
  tx: DbTransaction,
  actor: string,
): Promise<ReconcileResult> {
  assertAccountingEnabled();
  const candidates = await getUnreconciledOrders(tx);
  const result: ReconcileResult = { orders: 0, collections: 0, cogs: 0, returns: 0 };

  for (const candidate of candidates) {
    const [locked] = await tx
      .select()
      .from(orders)
      .where(eq(orders.id, candidate.order.id))
      .for("update");
    if (!locked) continue;
    const plan = await planOrder(tx, locked, candidate.deliveredAt, candidate.returnedAt);
    if (!plan) continue;

    const delivery = await postOrderDelivered(
      tx,
      locked,
      actor,
      new Date(`${plan.deliveredAt}T12:00:00Z`),
    );
    let returnRows = 0;
    if (plan.returnedAt) {
      const returned = await postOrderReturned(
        tx,
        locked,
        actor,
        new Date(`${plan.returnedAt}T12:00:00Z`),
      );
      returnRows = returned.saleReturns + returned.cogsReturns;
    }
    result.orders += 1;
    result.collections += delivery.collections;
    result.cogs += delivery.cogs;
    if (returnRows > 0) result.returns += 1;
  }
  return result;
}

export type CostCorrectionRow = {
  lineId: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  deliveredAt: string;
  productName: string;
  variantLabel: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  status: "delivered" | "returned";
  /** The option's current cost, offered as a starting point only. */
  suggestedCost: number | null;
};

/**
 * Delivered lines whose frozen cost is missing. This is a correction queue, not
 * an unknown margin: a new order can no longer freeze a null cost.
 */
export async function listCostCorrections(): Promise<CostCorrectionRow[]> {
  assertAccountingEnabled();
  const rows = await db
    .select({
      lineId: orderItems.id,
      orderId: orders.id,
      orderNumber: orders.orderNumber,
      customerName: orders.customerName,
      deliveredAt: sql<string>`min((${orderEvents.createdAt} at time zone ${DHAKA})::date)::text`,
      productName: orderItems.productName,
      variantLabel: orderItems.variantLabel,
      quantity: orderItems.quantity,
      unitPrice: orderItems.unitPrice,
      lineTotal: orderItems.lineTotal,
      status: orders.status,
      suggestedCost: productVariants.costPrice,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orderItems.orderId, orders.id))
    .innerJoin(
      orderEvents,
      and(
        eq(orderEvents.orderId, orders.id),
        eq(orderEvents.type, "status_change"),
        eq(orderEvents.toStatus, "delivered"),
      ),
    )
    .leftJoin(productVariants, eq(orderItems.variantId, productVariants.id))
    .where(
      and(
        inArray(orders.status, ["delivered", "returned"]),
        isNull(orderItems.costPrice),
      ),
    )
    .groupBy(orderItems.id, orders.id, productVariants.id)
    .orderBy(asc(orders.orderNumber), asc(orderItems.id));
  return rows.map((row) => ({
    ...row,
    status: row.status as "delivered" | "returned",
    quantity: Number(row.quantity),
    unitPrice: Number(row.unitPrice),
    lineTotal: Number(row.lineTotal),
    suggestedCost: row.suggestedCost === null ? null : Number(row.suggestedCost),
  }));
}

export type CostCorrectionResult = {
  orderId: string;
  ledgerEntryId: string | null;
};

/**
 * Correct one historical delivered line. The line is updated once, the missing
 * COGS is posted at the delivery date (never before go-live), and an order event
 * records the old and new cost and the actor. A returned order needs the cost on
 * the line for the migration, but its sale and cost already net to zero, so no
 * ledger row is invented. No automatic backfill exists.
 */
export async function correctLineCost(input: {
  lineId: string;
  costPrice: number;
  note?: string;
  actor: string;
}): Promise<CostCorrectionResult> {
  assertAccountingEnabled();
  if (!input.actor.trim()) throw new Error("A correction needs an actor.");
  return db.transaction(async (tx) => {
    const [item] = await tx
      .select({
        id: orderItems.id,
        orderId: orderItems.orderId,
        quantity: orderItems.quantity,
        productName: orderItems.productName,
        variantLabel: orderItems.variantLabel,
        costPrice: orderItems.costPrice,
        orderNumber: orders.orderNumber,
        paymentMethod: orders.paymentMethod,
        status: orders.status,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(eq(orderItems.id, input.lineId))
      .for("update");
    if (!item) throw new Error("Order line not found.");
    if (item.status !== "delivered" && item.status !== "returned")
      throw new Error("Only delivered or returned order lines can be corrected.");
    if (item.costPrice !== null)
      throw new Error("This line already has a frozen cost; it cannot be corrected again.");

    const [delivery] = await tx
      .select({ createdAt: orderEvents.createdAt })
      .from(orderEvents)
      .where(
        and(
          eq(orderEvents.orderId, item.orderId),
          eq(orderEvents.type, "status_change"),
          eq(orderEvents.toStatus, "delivered"),
        ),
      )
      .orderBy(desc(orderEvents.createdAt))
      .limit(1);
    if (!delivery) throw new Error("The delivery date is missing for this order.");
    const date = entryDate(delivery.createdAt);

    const [updated] = await tx
      .update(orderItems)
      .set({ costPrice: input.costPrice, updatedAt: new Date() })
      .where(and(eq(orderItems.id, item.id), isNull(orderItems.costPrice)))
      .returning({ id: orderItems.id });
    if (!updated) throw new Error("This line was already corrected.");

    const amount = input.costPrice * item.quantity;
    if (!Number.isSafeInteger(amount) || amount > 2_147_483_647)
      throw new Error("The corrected cost is too large to post.");
    const goLive = await getGoLiveDate(tx);
    let ledgerEntryId: string | null = null;
    if (item.status === "delivered" && goLive && date >= goLive && amount > 0) {
      const account = await paymentAccountFor(tx, item.paymentMethod);
      const entry = await postEntryInTransaction(tx, {
        occurredAt: date,
        kind: "cogs",
        direction: "out",
        amount,
        moneyAccountId: account.id,
        orderId: item.orderId,
        note: `Cost correction for ${item.orderNumber}`,
        actor: input.actor,
      });
      ledgerEntryId = entry.id;
    }

    await tx.insert(orderEvents).values({
      orderId: item.orderId,
      type: "system",
      actor: input.actor,
      message: `Cost corrected for ${item.productName} (${item.variantLabel}) × ${item.quantity}: none → ${input.costPrice} per unit.${input.note ? ` ${input.note}` : ""}`,
    });
    return { orderId: item.orderId, ledgerEntryId };
  });
}
