import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  expenseCategories,
  ledgerEntries,
  orderEvents,
  orderItems,
  orderReturns,
  orderReturnItems,
  orders,
} from "@/db/schema";
import { ADMIN_TIME_ZONE } from "@/lib/admin/format";
import { getReturnQuantities } from "@/lib/orders/returns";
import { assertAccountingEnabled } from "./availability";
import {
  allocateMoney,
  calculateOrderActualProfit,
  lineReturnNumbers,
  type ActualProfitLineInput,
  type OrderActualProfit,
} from "./margins";
import { ledgerPeriodSchema, type LedgerPeriod } from "./schema";
import { getGoLiveDate } from "./settings";

const DHAKA = sql.raw(`'${ADMIN_TIME_ZONE}'`);
const wholeTaka = (value: unknown): number => Number(value ?? 0);

const monthOf = (day: string) => day.slice(0, 7);
const monthStart = (month: string) => `${month}-01`;
function monthEnd(month: string) {
  const [year, monthNumber] = month.split("-").map(Number);
  const last = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return `${month}-${String(last).padStart(2, "0")}`;
}

export type ActualProfitProductRow = {
  productName: string;
  variantLabel: string;
  units: number;
  productSales: number;
  productCost: number;
  deliveryFee: number;
  courierCost: number;
  deliveryNet: number;
  overhead: number;
  actualProfit: number;
  actualUnitCost: number;
  unitProfit: number;
};

export type ActualProfitTotals = Omit<
  ActualProfitProductRow,
  "productName" | "variantLabel"
>;

export type OverheadMonth = {
  month: string;
  pool: number;
  units: number;
  perUnit: number;
  allocated: number;
  /** Pool left with no delivered unit to carry it. */
  unallocated: number;
};

export type ActualProfitReport = {
  rows: ActualProfitProductRow[];
  totals: ActualProfitTotals;
  overheadMonths: OverheadMonth[];
  /** Non-overhead expenses recorded in the period. */
  deliveryExpenses: number;
  /** Courier cost attributed to orders delivered in the period. */
  attributedCourier: number;
  /** Delivery expenses minus attributed courier cost. */
  unattributedDelivery: number;
  /** Delivered orders held back because a line still needs a cost correction. */
  correctionOrders: number;
  correctionUnits: number;
};

type DeliveredLineRow = {
  orderId: string;
  status: "delivered" | "returned";
  deliveredAt: string;
  subtotal: number;
  discount: number;
  deliveryFee: number;
  courierCost: number;
  lineId: string;
  productName: string;
  variantLabel: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  costPrice: number | null;
};

type FetchedOrder = {
  orderId: string;
  status: "delivered" | "returned";
  deliveredAt: string;
  subtotal: number;
  discount: number;
  deliveryFee: number;
  courierCost: number;
  lines: ActualProfitLineInput[];
};

/** The extra row that keeps a fully returned parcel's loss visible. */
const RETURNS_ROW_NAME = "Returns & write-offs";

/**
 * Sum the expense rows whose category counts as overhead. Reversals are ordinary
 * rows of the same kind, so the signed sum nets a voided bill to zero without a
 * special case. An uncategorised expense stays overhead: delivery bills should
 * be filed under a non-overhead category.
 */
async function overheadPool(month: string): Promise<number> {
  const [row] = await db
    .select({
      total: sql<string>`coalesce(sum(case when ${ledgerEntries.direction} = 'in' then -${ledgerEntries.amount} else ${ledgerEntries.amount} end), 0)::bigint`,
    })
    .from(ledgerEntries)
    .leftJoin(expenseCategories, eq(ledgerEntries.expenseCategoryId, expenseCategories.id))
    .where(
      and(
        eq(ledgerEntries.kind, "expense"),
        gte(ledgerEntries.occurredAt, monthStart(month)),
        lte(ledgerEntries.occurredAt, monthEnd(month)),
        sql`coalesce(${expenseCategories.isOverhead}, true)`,
      ),
    );
  return wholeTaka(row?.total);
}

async function deliveryExpenses(period: LedgerPeriod): Promise<number> {
  const [row] = await db
    .select({
      total: sql<string>`coalesce(sum(case when ${ledgerEntries.direction} = 'in' then -${ledgerEntries.amount} else ${ledgerEntries.amount} end), 0)::bigint`,
    })
    .from(ledgerEntries)
    .innerJoin(expenseCategories, eq(ledgerEntries.expenseCategoryId, expenseCategories.id))
    .where(
      and(
        eq(ledgerEntries.kind, "expense"),
        eq(expenseCategories.isOverhead, false),
        gte(ledgerEntries.occurredAt, period.from),
        lte(ledgerEntries.occurredAt, period.to),
      ),
    );
  return wholeTaka(row?.total);
}

async function deliveredOrders(from: string, to: string): Promise<FetchedOrder[]> {
  const rows = await db
    .select({
      orderId: orders.id,
      status: orders.status,
      deliveredAt: sql<string>`to_char(min(${orderEvents.createdAt} at time zone ${DHAKA}), 'YYYY-MM-DD')`,
      subtotal: orders.subtotal,
      discount: orders.discount,
      deliveryFee: orders.deliveryFee,
      courierCost: orders.courierCost,
      lineId: orderItems.id,
      productName: orderItems.productName,
      variantLabel: orderItems.variantLabel,
      quantity: orderItems.quantity,
      unitPrice: orderItems.unitPrice,
      lineTotal: orderItems.lineTotal,
      costPrice: orderItems.costPrice,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orderItems.orderId, orders.id))
    .innerJoin(
      orderEvents,
      and(
        eq(orderEvents.orderId, orders.id),
        eq(orderEvents.type, "status_change"),
        eq(orderEvents.toStatus, "delivered"),
        sql`(${orderEvents.createdAt} at time zone ${DHAKA})::date between ${from} and ${to}`,
      ),
    )
    .where(inArray(orders.status, ["delivered", "returned"]))
    .groupBy(orders.id, orders.status, orderItems.id)
    .orderBy(orders.id, orderItems.id);

  // Line-level returns are fetched once for the whole window rather than with a
  // correlated subquery per line.
  const orderIds = [...new Set((rows as DeliveredLineRow[]).map((row) => row.orderId))];
  const returned = orderIds.length
    ? await db
        .select({
          orderId: orderReturns.orderId,
          orderItemId: orderReturnItems.orderItemId,
          quantity: sql<string>`coalesce(sum(${orderReturnItems.quantity}), 0)::int`,
          restockedQuantity: sql<string>`coalesce(sum(${orderReturnItems.restockedQuantity}), 0)::int`,
        })
        .from(orderReturnItems)
        .innerJoin(orderReturns, eq(orderReturnItems.returnId, orderReturns.id))
        .where(inArray(orderReturns.orderId, orderIds))
        .groupBy(orderReturns.orderId, orderReturnItems.orderItemId)
    : [];
  const returnedByLine = new Map(
    returned.map((row) => [
      `${row.orderId}\u0000${row.orderItemId}`,
      { returned: Number(row.quantity), restocked: Number(row.restockedQuantity) },
    ]),
  );

  const grouped = new Map<string, FetchedOrder>();
  for (const row of rows as DeliveredLineRow[]) {
    let order = grouped.get(row.orderId);
    if (!order) {
      order = {
        orderId: row.orderId,
        status: row.status,
        deliveredAt: row.deliveredAt,
        subtotal: Number(row.subtotal),
        discount: Number(row.discount),
        deliveryFee: Number(row.deliveryFee),
        courierCost: Number(row.courierCost),
        lines: [],
      };
      grouped.set(row.orderId, order);
    }
    const back = returnedByLine.get(`${row.orderId}\u0000${row.lineId}`);
    order.lines.push({
      id: row.lineId,
      productName: row.productName,
      variantLabel: row.variantLabel,
      quantity: Number(row.quantity),
      unitPrice: Number(row.unitPrice),
      lineTotal: Number(row.lineTotal),
      costPrice: row.costPrice === null ? null : Number(row.costPrice),
      returnedQuantity: back?.returned ?? 0,
      restockedQuantity: back?.restocked ?? 0,
    });
  }
  return [...grouped.values()];
}

const soldUnitsOf = (order: FetchedOrder) =>
  order.lines.reduce(
    (total, line) =>
      total + lineReturnNumbers(line, order.status === "returned").soldUnits,
    0,
  );

/**
 * Actual profit grouped by product and option for delivered orders. Overhead is
 * allocated inside each delivery month, so an order's share does not change when
 * the report window changes. A month with overhead but no delivered units keeps
 * its pool visible as unallocated instead of inventing a per-unit figure.
 */
export async function getActualProfitReport(periodInput: unknown): Promise<ActualProfitReport> {
  assertAccountingEnabled();
  const period = ledgerPeriodSchema.parse(periodInput);
  const goLive = await getGoLiveDate();
  if (!goLive) return emptyReport();

  // Fetch whole months so same-month orders share its overhead even when the
  // report window starts or ends mid-month.
  const firstMonth = monthOf(period.from);
  const fetchFrom = goLive > monthStart(firstMonth) ? goLive : monthStart(firstMonth);
  const fetched = await deliveredOrders(fetchFrom, monthEnd(monthOf(period.to)));
  const ordersByMonth = new Map<string, FetchedOrder[]>();
  for (const order of fetched) {
    const month = monthOf(order.deliveredAt);
    const list = ordersByMonth.get(month) ?? [];
    list.push(order);
    ordersByMonth.set(month, list);
  }

  const months = monthsBetween(firstMonth, monthOf(period.to));
  const overheadByMonth = new Map<string, Map<string, number>>();
  const overheadMonths: OverheadMonth[] = [];
  for (const month of months) {
    const monthOrders = ordersByMonth.get(month) ?? [];
    const units = monthOrders.reduce((total, order) => total + soldUnitsOf(order), 0);
    const pool = await overheadPool(month);
    const shares =
      units > 0 ? allocateMoney(pool, monthOrders.map((order) => soldUnitsOf(order))) : [];
    overheadByMonth.set(
      month,
      new Map(monthOrders.map((order, index) => [order.orderId, shares[index] ?? 0])),
    );
    overheadMonths.push({
      month,
      pool,
      units,
      perUnit: units > 0 ? Math.round(pool / units) : 0,
      allocated: units > 0 ? pool : 0,
      unallocated: units > 0 ? 0 : pool,
    });
  }

  const rows = new Map<string, ActualProfitProductRow>();
  let correctionOrders = 0;
  let correctionUnits = 0;
  let attributedCourier = 0;
  for (const order of fetched) {
    if (order.deliveredAt < period.from || order.deliveredAt > period.to) continue;
    attributedCourier += order.courierCost;
    const overhead = overheadByMonth.get(monthOf(order.deliveredAt))?.get(order.orderId) ?? 0;
    const actual = calculateOrderActualProfit(
      {
        lines: order.lines,
        subtotal: order.subtotal,
        discount: order.discount,
        deliveryFee: order.deliveryFee,
        courierCost: order.courierCost,
        overhead,
      },
      { returned: order.status === "returned" },
    );
    if (!actual.complete) {
      correctionOrders += 1;
      correctionUnits += actual.totalUnits;
      continue;
    }
    // A fully returned parcel has no sold unit left to carry its costs, so its
    // courier bill and any damaged cost stay visible in one honest row.
    if (actual.fullyReturned) {
      if (actual.actualProfit !== null && actual.actualProfit !== 0) {
        const key = `${RETURNS_ROW_NAME}\u0000`;
        const row = rows.get(key) ?? {
          productName: RETURNS_ROW_NAME,
          variantLabel: "",
          units: 0,
          productSales: 0,
          productCost: 0,
          deliveryFee: 0,
          courierCost: 0,
          deliveryNet: 0,
          overhead: 0,
          actualProfit: 0,
          actualUnitCost: 0,
          unitProfit: 0,
        };
        row.productCost += actual.productCost ?? 0;
        row.courierCost += actual.courierCost;
        row.deliveryNet -= actual.courierCost;
        row.actualProfit += actual.actualProfit;
        rows.set(key, row);
      }
      continue;
    }
    for (const line of actual.lines) {
      const key = `${line.productName}\u0000${line.variantLabel}`;
      const row = rows.get(key) ?? {
        productName: line.productName,
        variantLabel: line.variantLabel,
        units: 0,
        productSales: 0,
        productCost: 0,
        deliveryFee: 0,
        courierCost: 0,
        deliveryNet: 0,
        overhead: 0,
        actualProfit: 0,
        actualUnitCost: 0,
        unitProfit: 0,
      };
      row.units += line.soldUnits;
      row.productSales += line.productSales;
      row.productCost += line.productCost ?? 0;
      row.deliveryFee += line.deliveryShare;
      row.courierCost += line.courierShare;
      row.deliveryNet += line.deliveryNet;
      row.overhead += line.overheadShare;
      row.actualProfit += line.actualProfit ?? 0;
      rows.set(key, row);
    }
  }

  const mapped = [...rows.values()]
    .map((row) => ({
      ...row,
      actualUnitCost:
        row.units > 0
          ? Math.round((row.productCost + row.courierCost + row.overhead) / row.units)
          : 0,
      unitProfit: row.units > 0 ? Math.round(row.actualProfit / row.units) : 0,
    }))
    .sort(
      (left, right) =>
        left.productName.localeCompare(right.productName) ||
        left.variantLabel.localeCompare(right.variantLabel),
    );

  const totals = mapped.reduce<ActualProfitTotals>(
    (sum, row) => ({
      units: sum.units + row.units,
      productSales: sum.productSales + row.productSales,
      productCost: sum.productCost + row.productCost,
      deliveryFee: sum.deliveryFee + row.deliveryFee,
      courierCost: sum.courierCost + row.courierCost,
      deliveryNet: sum.deliveryNet + row.deliveryNet,
      overhead: sum.overhead + row.overhead,
      actualProfit: sum.actualProfit + row.actualProfit,
      actualUnitCost: 0,
      unitProfit: 0,
    }),
    emptyTotals(),
  );
  totals.actualUnitCost =
    totals.units > 0
      ? Math.round((totals.productCost + totals.courierCost + totals.overhead) / totals.units)
      : 0;
  totals.unitProfit = totals.units > 0 ? Math.round(totals.actualProfit / totals.units) : 0;

  const recordedDelivery = await deliveryExpenses(period);
  return {
    rows: mapped,
    totals,
    overheadMonths,
    deliveryExpenses: recordedDelivery,
    attributedCourier,
    unattributedDelivery: recordedDelivery - attributedCourier,
    correctionOrders,
    correctionUnits,
  };
}

/**
 * The same calculation for one order detail. The order's overhead share comes
 * from its delivery month, so it matches the report exactly.
 */
export async function getOrderActualProfit(input: {
  order: {
    id: string;
    subtotal: number;
    discount: number;
    deliveryFee: number;
    courierCost: number;
  };
  items: readonly ActualProfitLineInput[];
  deliveredAt: string | null;
  returned?: boolean;
}): Promise<OrderActualProfit> {
  assertAccountingEnabled();
  const back = await getReturnQuantities(input.order.id);
  const items = input.items.map((item) => ({
    ...item,
    returnedQuantity: back.get(item.id)?.returned ?? 0,
    restockedQuantity: back.get(item.id)?.restocked ?? 0,
  }));

  let overhead = 0;
  if (input.deliveredAt && !input.returned) {
    const month = monthOf(input.deliveredAt);
    const pool = await overheadPool(month);
    const monthOrders = await deliveredOrders(monthStart(month), monthEnd(month));
    const shares = allocateMoney(pool, monthOrders.map((order) => soldUnitsOf(order)));
    const index = monthOrders.findIndex((order) => order.orderId === input.order.id);
    overhead = index >= 0 ? (shares[index] ?? 0) : 0;
  }

  return calculateOrderActualProfit(
    {
      lines: items,
      subtotal: input.order.subtotal,
      discount: input.order.discount,
      deliveryFee: input.order.deliveryFee,
      courierCost: input.order.courierCost,
      overhead,
    },
    { returned: input.returned },
  );
}

function monthsBetween(from: string, to: string): string[] {
  const months: string[] = [];
  let [year, month] = from.split("-").map(Number);
  const [endYear, endMonth] = to.split("-").map(Number);
  while (year < endYear || (year === endYear && month <= endMonth)) {
    months.push(`${year}-${String(month).padStart(2, "0")}`);
    month += 1;
    if (month === 13) {
      year += 1;
      month = 1;
    }
  }
  return months;
}

function emptyTotals(): ActualProfitTotals {
  return {
    units: 0,
    productSales: 0,
    productCost: 0,
    deliveryFee: 0,
    courierCost: 0,
    deliveryNet: 0,
    overhead: 0,
    actualProfit: 0,
    actualUnitCost: 0,
    unitProfit: 0,
  };
}

function emptyReport(): ActualProfitReport {
  return {
    rows: [],
    totals: emptyTotals(),
    overheadMonths: [],
    deliveryExpenses: 0,
    attributedCourier: 0,
    unattributedDelivery: 0,
    correctionOrders: 0,
    correctionUnits: 0,
  };
}
