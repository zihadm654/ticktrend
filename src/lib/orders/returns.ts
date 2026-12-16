import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "@/lib/zod";
import { db, type DbExecutor, type DbTransaction } from "@/db";
import {
  ledgerEntries,
  orderEvents,
  orderItems,
  orderReturnItems,
  orderReturns,
  orders,
  productVariants,
} from "@/db/schema";
import { isAccountingEnabled } from "@/lib/accounting/availability";
import { allocateMoney } from "@/lib/accounting/margins";
import { postEntryInTransaction } from "@/lib/accounting/ledger";
import { getGoLiveDate } from "@/lib/accounting/settings";

/**
 * A return is a dated event with one row per line. The shop may keep part of an
 * order, and a returned watch may be damaged rather than fit for the shelf, so
 * the event records both the quantity that came back and how much was restocked.
 */

const id = z.string().trim().min(1).max(64);

export const returnLineInputSchema = z.object({
  orderItemId: id,
  quantity: z.int().positive().max(10_000),
  restockedQuantity: z.int().min(0).max(10_000),
});

export const returnInputSchema = z
  .object({
    occurredAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD."),
    reason: z.string().trim().max(500).optional(),
    lines: z.array(returnLineInputSchema).min(1).max(50),
  })
  .superRefine((value, ctx) => {
    const ids = value.lines.map((line) => line.orderItemId);
    if (new Set(ids).size !== ids.length)
      ctx.addIssue({ code: "custom", message: "Each order line can appear once in a return." });
    for (const line of value.lines)
      if (line.restockedQuantity > line.quantity)
        ctx.addIssue({ code: "custom", message: "Restocked units cannot exceed returned units." });
  });
export type ReturnInput = z.infer<typeof returnInputSchema>;

export type ReturnLine = z.infer<typeof returnLineInputSchema>;

type OrderRow = typeof orders.$inferSelect;

async function returnedQuantities(
  executor: DbExecutor,
  orderId: string,
): Promise<Map<string, number>> {
  const rows = await executor
    .select({
      orderItemId: orderReturnItems.orderItemId,
      quantity: sql<string>`coalesce(sum(${orderReturnItems.quantity}), 0)::int`,
    })
    .from(orderReturnItems)
    .innerJoin(orderReturns, eq(orderReturnItems.returnId, orderReturns.id))
    .where(eq(orderReturns.orderId, orderId))
    .groupBy(orderReturnItems.orderItemId);
  return new Map(rows.map((row) => [row.orderItemId, Number(row.quantity)]));
}

export type RemainingReturnLine = {
  orderItemId: string;
  productName: string;
  variantLabel: string;
  quantity: number;
  remaining: number;
};

/** The lines an admin can still return, with the quantity left on each. */
export async function listReturnableLines(
  executor: DbExecutor,
  orderId: string,
): Promise<RemainingReturnLine[]> {
  const [items, returned] = await Promise.all([
    executor.select().from(orderItems).where(eq(orderItems.orderId, orderId)).orderBy(asc(orderItems.id)),
    returnedQuantities(executor, orderId),
  ]);
  return items.map((item) => ({
    orderItemId: item.id,
    productName: item.productName,
    variantLabel: item.variantLabel,
    quantity: item.quantity,
    remaining: Math.max(0, item.quantity - (returned.get(item.id) ?? 0)),
  }));
}

export type ReturnRecordResult = {
  returnId: string | null;
  saleReturn: number;
  cogsReturn: number;
  fullyReturned: boolean;
};

type ReturnOptions = {
  occurredAt: string;
  reason?: string;
  actor: string;
  /** Seed/import turns this off so historical fixtures never post to live books. */
  accounting?: boolean;
};

/**
 * Write one return event and its consequences inside the caller's transaction.
 * Returns an empty result when every unit is already back, so the status path
 * and the explicit action can share this function without double-posting.
 */
export async function recordReturnInTransaction(
  tx: DbTransaction,
  order: OrderRow,
  lines: readonly ReturnLine[],
  options: ReturnOptions,
): Promise<ReturnRecordResult> {
  if (!options.actor.trim()) throw new Error("A return needs an actor.");
  if (order.status !== "delivered" && order.status !== "shipped")
    throw new Error("Only a delivered or shipped order can be returned.");
  if (!lines.length) return { returnId: null, saleReturn: 0, cogsReturn: 0, fullyReturned: false };

  const [items, already] = await Promise.all([
    tx.select().from(orderItems).where(eq(orderItems.orderId, order.id)).orderBy(asc(orderItems.id)),
    returnedQuantities(tx, order.id),
  ]);
  const byId = new Map(items.map((item) => [item.id, item]));

  for (const line of lines) {
    const item = byId.get(line.orderItemId);
    if (!item) throw new Error("Order line not found.");
    if (line.quantity <= 0) throw new Error("Return quantity must be positive.");
    const left = item.quantity - (already.get(item.id) ?? 0);
    if (line.quantity > left)
      throw new Error(
        `Cannot return ${line.quantity} of ${item.productName}: only ${left} left to return.`,
      );
    if (line.restockedQuantity > line.quantity)
      throw new Error("Restocked units cannot exceed returned units.");
  }

  const [header] = await tx
    .insert(orderReturns)
    .values({
      orderId: order.id,
      occurredAt: options.occurredAt,
      reason: options.reason?.trim() || null,
      actor: options.actor,
    })
    .returning();
  await tx.insert(orderReturnItems).values(
    lines.map((line) => ({
      returnId: header.id,
      orderItemId: line.orderItemId,
      quantity: line.quantity,
      restockedQuantity: line.restockedQuantity,
    })),
  );

  const when = new Date();
  for (const line of lines) {
    const item = byId.get(line.orderItemId)!;
    if (line.restockedQuantity > 0 && item.variantId) {
      await tx
        .update(productVariants)
        .set({
          stockQuantity: sql`${productVariants.stockQuantity} + ${line.restockedQuantity}`,
          updatedAt: when,
        })
        .where(eq(productVariants.id, item.variantId));
    }
  }

  const returnedNow = new Map(already);
  for (const line of lines)
    returnedNow.set(line.orderItemId, (returnedNow.get(line.orderItemId) ?? 0) + line.quantity);
  const ordered = items.reduce((total, item) => total + item.quantity, 0);
  const returned = [...returnedNow.values()].reduce((total, quantity) => total + quantity, 0);
  const fullyReturned = returned === ordered;

  let saleReturn = 0;
  let cogsReturn = 0;
  const accounting = isAccountingEnabled() && options.accounting !== false;
  if (accounting && (await getGoLiveDate(tx))) {
    const [sale] = await tx
      .select({ moneyAccountId: ledgerEntries.moneyAccountId })
      .from(ledgerEntries)
      .where(
        and(
          eq(ledgerEntries.orderId, order.id),
          eq(ledgerEntries.kind, "sale_collection"),
          isNull(ledgerEntries.reversesId),
          isNull(ledgerEntries.voidedAt),
        ),
      )
      .limit(1);
    // A shipped order that never reached delivery has no sale in the books, so
    // the return restocks the parcel without inventing revenue.
    if (sale) {
      const discountShares = allocateMoney(
        order.discount,
        items.map((item) => item.lineTotal),
      );
      const indexById = new Map(items.map((item, index) => [item.id, index]));
      const linesById = new Map(lines.map((line) => [line.orderItemId, line]));
      for (const item of items) {
        const line = linesById.get(item.id);
        if (!line) continue;
        const index = indexById.get(item.id)!;
        const unitDiscounts = allocateMoney(
          discountShares[index] ?? 0,
          Array.from({ length: item.quantity }, () => 1),
        );
        const start = already.get(item.id) ?? 0;
        const discount = unitDiscounts
          .slice(start, start + line.quantity)
          .reduce((total, value) => total + value, 0);
        saleReturn += item.unitPrice * line.quantity - discount;
        cogsReturn += line.restockedQuantity * (item.costPrice ?? 0);
      }
      // A failed parcel takes the delivery charge with it; a partial return keeps
      // it. This makes a full return net to zero against the original collection.
      if (fullyReturned) saleReturn += order.deliveryFee;

      if (saleReturn > 0) {
        await postEntryInTransaction(tx, {
          occurredAt: options.occurredAt,
          kind: "sale_return",
          direction: "out",
          amount: saleReturn,
          moneyAccountId: sale.moneyAccountId,
          orderId: order.id,
          note: `Return of ${order.orderNumber}`,
          actor: options.actor,
        });
      }
      if (cogsReturn > 0) {
        await postEntryInTransaction(tx, {
          occurredAt: options.occurredAt,
          kind: "cogs_return",
          direction: "in",
          amount: cogsReturn,
          moneyAccountId: sale.moneyAccountId,
          orderId: order.id,
          note: `Restocked return of ${order.orderNumber}`,
          actor: options.actor,
        });
      }
    }
  }

  const described = lines
    .map((line) => {
      const item = byId.get(line.orderItemId)!;
      const damaged = line.quantity - line.restockedQuantity;
      return `${line.quantity} × ${item.productName} (${item.variantLabel}), ${line.restockedQuantity} restocked${
        damaged > 0 ? `, ${damaged} damaged` : ""
      }`;
    })
    .join("; ");
  await tx.insert(orderEvents).values({
    orderId: order.id,
    type: "system",
    actor: options.actor,
    message: `Return recorded: ${described}.${options.reason ? ` Reason: ${options.reason}` : ""}`,
  });

  return { returnId: header.id, saleReturn, cogsReturn, fullyReturned };
}

/** Record a return and, when it takes the last unit, close the order as returned. */
export async function recordOrderReturn(
  orderId: string,
  input: ReturnInput & { actor: string; accounting?: boolean },
): Promise<ReturnRecordResult> {
  const parsed = returnInputSchema.parse(input);
  return db.transaction(async (tx) => {
    const [order] = await tx
      .select()
      .from(orders)
      .where(eq(orders.id, orderId))
      .for("update");
    if (!order) throw new Error("Order not found.");
    const result = await recordReturnInTransaction(tx, order, parsed.lines, {
      occurredAt: parsed.occurredAt,
      reason: parsed.reason,
      actor: input.actor,
      accounting: input.accounting,
    });
    if (result.fullyReturned) {
      const { transitionOrderInTransaction } = await import("./transitions");
      await transitionOrderInTransaction(tx, order.id, "returned", {
        actor: input.actor,
        message: parsed.reason ? `Return: ${parsed.reason}` : "All units returned.",
        accounting: input.accounting,
      });
    }
    return result;
  });
}

export type OrderReturnView = {
  id: string;
  occurredAt: string;
  reason: string | null;
  actor: string;
  items: {
    id: string;
    orderItemId: string;
    productName: string;
    variantLabel: string;
    quantity: number;
    restockedQuantity: number;
  }[];
};

/** Every return event for one order, for the detail page and its timeline. */
export async function getOrderReturns(orderId: string): Promise<OrderReturnView[]> {
  const headers = await db
    .select()
    .from(orderReturns)
    .where(eq(orderReturns.orderId, orderId))
    .orderBy(asc(orderReturns.occurredAt), asc(orderReturns.createdAt));
  if (!headers.length) return [];
  const items = await db
    .select({
      id: orderReturnItems.id,
      returnId: orderReturnItems.returnId,
      orderItemId: orderReturnItems.orderItemId,
      productName: orderItems.productName,
      variantLabel: orderItems.variantLabel,
      quantity: orderReturnItems.quantity,
      restockedQuantity: orderReturnItems.restockedQuantity,
    })
    .from(orderReturnItems)
    .innerJoin(orderItems, eq(orderReturnItems.orderItemId, orderItems.id))
    .where(inArray(orderReturnItems.returnId, headers.map((header) => header.id)))
    .orderBy(asc(orderReturnItems.id));
  return headers.map((header) => ({
    id: header.id,
    occurredAt: header.occurredAt,
    reason: header.reason,
    actor: header.actor,
    items: items
      .filter((item) => item.returnId === header.id)
      .map((item) => ({
        id: item.id,
        orderItemId: item.orderItemId,
        productName: item.productName,
        variantLabel: item.variantLabel,
        quantity: item.quantity,
        restockedQuantity: item.restockedQuantity,
      })),
  }));
}

/** Units returned and restocked on each line, for the profit calculation. */
export type ReturnQuantities = { returned: number; restocked: number };

export async function getReturnQuantities(
  orderId: string,
): Promise<Map<string, ReturnQuantities>> {
  const rows = await db
    .select({
      orderItemId: orderReturnItems.orderItemId,
      returned: sql<string>`coalesce(sum(${orderReturnItems.quantity}), 0)::int`,
      restocked: sql<string>`coalesce(sum(${orderReturnItems.restockedQuantity}), 0)::int`,
    })
    .from(orderReturnItems)
    .innerJoin(orderReturns, eq(orderReturnItems.returnId, orderReturns.id))
    .where(eq(orderReturns.orderId, orderId))
    .groupBy(orderReturnItems.orderItemId);
  return new Map(
    rows.map((row) => [
      row.orderItemId,
      { returned: Number(row.returned), restocked: Number(row.restocked) },
    ]),
  );
}
