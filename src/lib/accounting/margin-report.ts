import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { orderEvents, orderItems, orders } from "@/db/schema";
import { ADMIN_TIME_ZONE } from "@/lib/admin/format";
import { assertAccountingEnabled } from "./availability";
import { ledgerPeriodSchema } from "./schema";
import { getGoLiveDate } from "./settings";

const DHAKA = sql.raw(`'${ADMIN_TIME_ZONE}'`);
const wholeTaka = (value: unknown): number => Number(value ?? 0);

/**
 * Gross margin from frozen order-line costs, grouped by product and option.
 * This is an operational report over order lines, never a ledger figure: the
 * ledger remains authoritative for cash, cost of goods and trading profit.
 * Unknown frozen costs stay unknown and are reported separately, never zero.
 */

export type ProductMarginRow = {
  productName: string;
  variantLabel: string;
  /** All units, known and unknown cost. */
  units: number;
  /** All sales, known and unknown cost. */
  sales: number;
  /** Frozen cost of the known-cost units. */
  knownCost: number;
  /** Known sales minus known cost. Unknown lines never inflate this. */
  knownMargin: number;
  /** Units whose frozen cost is unknown. */
  unknownUnits: number;
  /** Sales on those unknown-cost lines. */
  unknownSales: number;
};

export type ProductMarginTotals = {
  units: number;
  sales: number;
  knownCost: number;
  knownMargin: number;
  unknownUnits: number;
  unknownSales: number;
};

export type ProductMarginReport = {
  rows: ProductMarginRow[];
  totals: ProductMarginTotals;
};

/**
 * Delivered lines in the period, grouped by product and option. Deliveries
 * before go-live never entered the books and are excluded; returned orders are
 * excluded so a return does not create margin. The delivered event gives the
 * period date, matching how the ledger counts cost of goods.
 */
export async function getProductMargins(periodInput: unknown): Promise<ProductMarginReport> {
  assertAccountingEnabled();
  const period = ledgerPeriodSchema.parse(periodInput);
  const goLive = await getGoLiveDate();
  if (!goLive) return { rows: [], totals: emptyTotals() };

  const rows = await db
    .select({
      productName: orderItems.productName,
      variantLabel: orderItems.variantLabel,
      units: sql<string>`coalesce(sum(${orderItems.quantity}), 0)::bigint`,
      sales: sql<string>`coalesce(sum(${orderItems.lineTotal}), 0)::bigint`,
      knownSales: sql<string>`coalesce(sum(${orderItems.lineTotal}) filter (where ${orderItems.costPrice} is not null), 0)::bigint`,
      knownCost: sql<string>`coalesce(sum(${orderItems.costPrice}::bigint * ${orderItems.quantity}) filter (where ${orderItems.costPrice} is not null), 0)::bigint`,
      unknownUnits: sql<string>`coalesce(sum(${orderItems.quantity}) filter (where ${orderItems.costPrice} is null), 0)::bigint`,
      unknownSales: sql<string>`coalesce(sum(${orderItems.lineTotal}) filter (where ${orderItems.costPrice} is null), 0)::bigint`,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orderItems.orderId, orders.id))
    .innerJoin(
      orderEvents,
      and(
        eq(orderEvents.orderId, orders.id),
        eq(orderEvents.type, "status_change"),
        eq(orderEvents.toStatus, "delivered"),
        sql`(${orderEvents.createdAt} at time zone ${DHAKA})::date >= ${goLive}`,
        sql`(${orderEvents.createdAt} at time zone ${DHAKA})::date between ${period.from} and ${period.to}`,
      ),
    )
    .where(eq(orders.status, "delivered"))
    .groupBy(orderItems.productName, orderItems.variantLabel)
    .orderBy(orderItems.productName, orderItems.variantLabel);

  const mapped: ProductMarginRow[] = rows.map((row) => {
    const knownSales = wholeTaka(row.knownSales);
    const knownCost = wholeTaka(row.knownCost);
    return {
      productName: row.productName,
      variantLabel: row.variantLabel,
      units: wholeTaka(row.units),
      sales: wholeTaka(row.sales),
      knownCost,
      knownMargin: knownSales - knownCost,
      unknownUnits: wholeTaka(row.unknownUnits),
      unknownSales: wholeTaka(row.unknownSales),
    };
  });

  return {
    rows: mapped,
    totals: mapped.reduce<ProductMarginTotals>(
      (totals, row) => ({
        units: totals.units + row.units,
        sales: totals.sales + row.sales,
        knownCost: totals.knownCost + row.knownCost,
        knownMargin: totals.knownMargin + row.knownMargin,
        unknownUnits: totals.unknownUnits + row.unknownUnits,
        unknownSales: totals.unknownSales + row.unknownSales,
      }),
      emptyTotals(),
    ),
  };
}

function emptyTotals(): ProductMarginTotals {
  return { units: 0, sales: 0, knownCost: 0, knownMargin: 0, unknownUnits: 0, unknownSales: 0 };
}
