import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import {
  allocateMoney,
  calculateOrderActualProfit,
  type ActualProfitLineInput,
} from "../src/lib/accounting/margins";
import {
  customers,
  expenseCategories,
  ledgerEntries,
  moneyAccounts,
  orderEvents,
  orderItems,
  orderReturnItems,
  orderReturns,
  orders,
  settings,
} from "../src/db/schema";

let database: typeof import("../src/db");
let report: typeof import("../src/lib/accounting/margin-report");
const project = process.cwd();
let temporary: string;
const GO_LIVE = "2026-03-01";
const MARCH = { from: "2026-03-01", to: "2026-03-31" };
const APRIL = { from: "2026-04-01", to: "2026-04-30" };

before(async () => {
  temporary = mkdtempSync(join(tmpdir(), "ttf-actual-profit-"));
  process.chdir(temporary);
  delete process.env.DATABASE_URL;
  Object.assign(process.env, { NODE_ENV: "test" });
  database = await import("../src/db");
  report = await import("../src/lib/accounting/margin-report");
  await migrate(database.db, { migrationsFolder: join(project, "src/db/migrations") });
  // Model an old store that still has delivered lines awaiting cost correction.
  await database.db.execute(sql`ALTER TABLE "order_items" ALTER COLUMN "cost_price" DROP NOT NULL`);
  await database.db.insert(moneyAccounts).values({ id: "cash", name: "Counter cash", kind: "cash" });
});

beforeEach(async () => {
  await database.db.delete(ledgerEntries);
  await database.db.delete(expenseCategories);
  await database.db.delete(orderReturnItems);
  await database.db.delete(orderReturns);
  await database.db.delete(orderEvents);
  await database.db.delete(orderItems);
  await database.db.delete(orders);
  await database.db.delete(customers);
  await database.db.delete(settings);
  await database.db.insert(settings).values({ key: "accounting.goLiveDate", value: GO_LIVE });
});

after(async () => {
  await database?.closeDb();
  process.chdir(project);
  if (temporary) rmSync(temporary, { recursive: true, force: true });
});

const line = (overrides: Partial<ActualProfitLineInput> = {}): ActualProfitLineInput => ({
  id: "line",
  productName: "Atlas",
  variantLabel: "Steel",
  quantity: 1,
  unitPrice: 1_000,
  lineTotal: 1_000,
  costPrice: 600,
  ...overrides,
});

test("allocation shares always add up to the amount, including remainders and negatives", () => {
  for (const [total, weights] of [
    [100, [1, 1, 1]],
    [10_000, [3, 2, 1]],
    [1, [1, 1, 1]],
    [-101, [2, 3]],
    [0, [4, 1]],
    [7, [0, 0]],
  ] as const) {
    const shares = allocateMoney(total, weights);
    assert.equal(
      shares.reduce((sum, share) => sum + share, 0),
      total,
      `${total} over ${weights.join(",")}`,
    );
  }
  assert.deepEqual(allocateMoney(100, [1, 1, 1]), [34, 33, 33]);
});

test("actual profit subtracts purchase, courier and overhead from what the customer paid", () => {
  const actual = calculateOrderActualProfit({
    subtotal: 10_000,
    discount: 1_000,
    deliveryFee: 200,
    courierCost: 120,
    overhead: 500,
    lines: [
      line({ id: "a", quantity: 2, unitPrice: 4_000, lineTotal: 8_000, costPrice: 2_500 }),
      line({ id: "b", productName: "Orbit", quantity: 1, unitPrice: 2_000, lineTotal: 2_000, costPrice: 1_000 }),
    ],
  });

  assert.equal(actual.revenue, 9_200);
  assert.equal(actual.productSales, 9_000);
  assert.equal(actual.productCost, 6_000);
  assert.equal(actual.deliveryNet, 80);
  assert.equal(actual.actualProfit, 2_580);
  assert.equal(actual.complete, true);
  assert.equal(actual.correctionNeeded, false);
  assert.equal(
    actual.lines.reduce((sum, item) => sum + (item.actualProfit ?? 0), 0),
    actual.actualProfit,
  );
  assert.equal(actual.lines[0].actualUnitCost, 2_707);
});

test("discount is split by line value while delivery, courier and overhead split by unit", () => {
  const actual = calculateOrderActualProfit({
    subtotal: 9_000,
    discount: 900,
    deliveryFee: 300,
    courierCost: 120,
    overhead: 600,
    lines: [
      line({ id: "a", quantity: 1, unitPrice: 6_000, lineTotal: 6_000, costPrice: 4_000 }),
      line({ id: "b", productName: "Orbit", quantity: 2, unitPrice: 1_500, lineTotal: 3_000, costPrice: 1_000 }),
    ],
  });

  assert.deepEqual(
    actual.lines.map((item) => [item.discountShare, item.deliveryShare, item.courierShare, item.overheadShare]),
    [
      [600, 100, 40, 200],
      [300, 200, 80, 400],
    ],
  );
  assert.equal(
    actual.lines.reduce((sum, item) => sum + item.productSales, 0),
    actual.productSales,
  );
});

test("a returned order keeps the courier bill it cannot recover", () => {
  const actual = calculateOrderActualProfit(
    {
      subtotal: 5_000,
      discount: 0,
      deliveryFee: 100,
      courierCost: 80,
      overhead: 400,
      lines: [line({ quantity: 2, unitPrice: 2_500, lineTotal: 5_000, costPrice: 1_500 })],
    },
    { returned: true },
  );

  assert.equal(actual.returned, true);
  assert.equal(actual.fullyReturned, true);
  assert.equal(actual.soldUnits, 0);
  assert.equal(actual.returnedUnits, 2);
  assert.equal(actual.restockedUnits, 2);
  assert.equal(actual.revenue, 0, "the delivery fee comes back with the parcel");
  assert.equal(actual.productCost, 0);
  assert.equal(actual.overhead, 0, "a fully returned order carries no overhead");
  assert.equal(actual.writeOff, 80);
  assert.equal(actual.actualProfit, -80);
  assert.ok(actual.lines.every((item) => item.actualProfit === 0));
});

test("a partial return counts sold units and keeps the delivery fee", () => {
  const actual = calculateOrderActualProfit({
    subtotal: 10_000,
    discount: 0,
    deliveryFee: 200,
    courierCost: 120,
    overhead: 1_000,
    lines: [
      line({
        quantity: 2,
        unitPrice: 5_000,
        lineTotal: 10_000,
        costPrice: 3_000,
        returnedQuantity: 1,
        restockedQuantity: 1,
      }),
    ],
  });

  assert.equal(actual.soldUnits, 1);
  assert.equal(actual.returnedUnits, 1);
  assert.equal(actual.restockedUnits, 1);
  assert.equal(actual.damagedUnits, 0);
  assert.equal(actual.fullyReturned, false);
  assert.equal(actual.productSales, 5_000);
  assert.equal(actual.productCost, 3_000, "a restocked unit gives its cost back");
  assert.equal(actual.deliveryFee, 200);
  assert.equal(actual.actualProfit, 1_080);
  assert.equal(actual.lines[0].actualUnitCost, 4_120);
});

test("a damaged return keeps its cost and stays a loss", () => {
  const actual = calculateOrderActualProfit({
    subtotal: 10_000,
    discount: 0,
    deliveryFee: 200,
    courierCost: 120,
    overhead: 1_000,
    lines: [
      line({
        quantity: 2,
        unitPrice: 5_000,
        lineTotal: 10_000,
        costPrice: 3_000,
        returnedQuantity: 1,
        restockedQuantity: 0,
      }),
    ],
  });

  assert.equal(actual.damagedUnits, 1);
  assert.equal(actual.productCost, 6_000, "sold and damaged units both cost money");
  assert.equal(actual.actualProfit, -1_920);
});

test("a fully returned order with a damaged unit carries the write-off", () => {
  const actual = calculateOrderActualProfit({
    subtotal: 10_000,
    discount: 0,
    deliveryFee: 200,
    courierCost: 80,
    overhead: 1_000,
    lines: [
      line({
        quantity: 2,
        unitPrice: 5_000,
        lineTotal: 10_000,
        costPrice: 1_500,
        returnedQuantity: 2,
        restockedQuantity: 1,
      }),
    ],
  });

  assert.equal(actual.fullyReturned, true);
  assert.equal(actual.soldUnits, 0);
  assert.equal(actual.restockedUnits, 1);
  assert.equal(actual.damagedUnits, 1);
  assert.equal(actual.productCost, 1_500);
  assert.equal(actual.revenue, 0);
  assert.equal(actual.overhead, 0);
  assert.equal(actual.writeOff, 1_580);
  assert.equal(actual.actualProfit, -1_580);
});

test("a legacy line with no frozen cost is incomplete, never valued at zero", () => {
  const actual = calculateOrderActualProfit({
    subtotal: 1_000,
    discount: 0,
    deliveryFee: 0,
    courierCost: 0,
    overhead: 0,
    lines: [line({ costPrice: null })],
  });

  assert.equal(actual.complete, false);
  assert.equal(actual.correctionNeeded, true);
  assert.equal(actual.productCost, null);
  assert.equal(actual.actualProfit, null);
  assert.equal(actual.lines[0].actualProfit, null);
  assert.equal(actual.lines[0].actualUnitCost, null);
});

let orderNumber = 0;
type TestLine = {
  productName: string;
  variantLabel: string;
  unitPrice: number;
  quantity: number;
  costPrice: number | null;
};

async function addExpense(input: {
  category: string;
  isOverhead: boolean;
  amount: number;
  occurredAt: string;
}) {
  let [category] = await database.db
    .select()
    .from(expenseCategories)
    .where(eq(expenseCategories.name, input.category))
    .limit(1);
  if (!category) {
    [category] = await database.db
      .insert(expenseCategories)
      .values({ name: input.category, isOverhead: input.isOverhead })
      .returning();
  }
  await database.db.insert(ledgerEntries).values({
    occurredAt: input.occurredAt,
    kind: "expense",
    direction: "out",
    amount: input.amount,
    affectsCash: true,
    moneyAccountId: "cash",
    expenseCategoryId: category.id,
    actor: "fixture-admin",
  });
}

async function addOrder(input: {
  deliveredAt: string;
  lines: TestLine[];
  status?: "delivered" | "returned";
  returnedAt?: string;
  deliveryFee?: number;
  courierCost?: number;
  discount?: number;
}) {
  const suffix = ++orderNumber;
  const customerId = `profit-customer-${suffix}`;
  const orderId = `profit-order-${suffix}`;
  const subtotal = input.lines.reduce((total, item) => total + item.unitPrice * item.quantity, 0);
  const deliveryFee = input.deliveryFee ?? 0;
  const discount = input.discount ?? 0;
  await database.db.insert(customers).values({
    id: customerId,
    name: "Fixture Customer",
    phone: `+88017123456${String(suffix).padStart(2, "0")}`,
  });
  await database.db.insert(orders).values({
    id: orderId,
    orderNumber: `PROFIT-${suffix}`,
    customerId,
    customerName: "Fixture Customer",
    customerPhone: "+8801712345678",
    shippingAddress: { line1: "Fixture Road", area: "Test", city: "Dhaka", zone_id: "zone" },
    deliveryZoneId: "zone",
    deliveryFee,
    subtotal,
    discount,
    total: subtotal + deliveryFee - discount,
    courierCost: input.courierCost ?? 0,
    paymentMethod: "cod",
    status: input.status ?? "delivered",
    createdAt: new Date(input.deliveredAt),
  });
  await database.db.insert(orderItems).values(
    input.lines.map((item) => ({
      orderId,
      productName: item.productName,
      variantLabel: item.variantLabel,
      brandName: "Fixture House",
      unitPrice: item.unitPrice,
      quantity: item.quantity,
      lineTotal: item.unitPrice * item.quantity,
      costPrice: item.costPrice === null ? sql`null` : item.costPrice,
    })),
  );
  await database.db.insert(orderEvents).values({
    orderId,
    type: "status_change",
    fromStatus: "shipped",
    toStatus: "delivered",
    actor: "fixture-admin",
    createdAt: new Date(input.deliveredAt),
    updatedAt: new Date(input.deliveredAt),
  });
  if (input.status === "returned" && input.returnedAt) {
    await database.db.insert(orderEvents).values({
      orderId,
      type: "status_change",
      fromStatus: "delivered",
      toStatus: "returned",
      actor: "fixture-admin",
      createdAt: new Date(input.returnedAt),
      updatedAt: new Date(input.returnedAt),
    });
  }
  return orderId;
}

async function addReturn(
  orderId: string,
  lines: { index: number; quantity: number; restockedQuantity: number }[],
  occurredAt = "2026-03-20",
) {
  const items = await database.db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId))
    .orderBy(orderItems.id);
  const [header] = await database.db
    .insert(orderReturns)
    .values({ orderId, occurredAt, actor: "fixture-admin", reason: "Fixture return" })
    .returning();
  await database.db.insert(orderReturnItems).values(
    lines.map((line) => ({
      returnId: header.id,
      orderItemId: items[line.index].id,
      quantity: line.quantity,
      restockedQuantity: line.restockedQuantity,
    })),
  );
}

test("the report allocates monthly overhead by units and reconciles delivery cost", async () => {
  await addExpense({ category: "Rent", isOverhead: true, amount: 3_000, occurredAt: "2026-03-02" });
  await addExpense({ category: "Courier", isOverhead: false, amount: 1_000, occurredAt: "2026-03-03" });
  const atlas = await addOrder({
    deliveredAt: "2026-03-05T10:00:00Z",
    deliveryFee: 200,
    courierCost: 120,
    lines: [{ productName: "Atlas", variantLabel: "Steel", unitPrice: 5_000, quantity: 2, costPrice: 3_000 }],
  });
  await addOrder({
    deliveredAt: "2026-03-10T10:00:00Z",
    deliveryFee: 100,
    courierCost: 60,
    lines: [{ productName: "Orbit", variantLabel: "Leather", unitPrice: 4_000, quantity: 1, costPrice: 2_000 }],
  });
  await addOrder({
    deliveredAt: "2026-03-15T10:00:00Z",
    status: "returned",
    returnedAt: "2026-03-18T10:00:00Z",
    lines: [{ productName: "Returned", variantLabel: "Steel", unitPrice: 9_000, quantity: 3, costPrice: 5_000 }],
  });
  await addOrder({
    deliveredAt: "2026-02-20T10:00:00Z",
    lines: [{ productName: "Before go-live", variantLabel: "Steel", unitPrice: 7_000, quantity: 4, costPrice: 4_000 }],
  });

  const result = await report.getActualProfitReport(MARCH);

  assert.equal(result.rows.length, 2);
  const atlasRow = result.rows.find((row) => row.productName === "Atlas")!;
  assert.equal(atlasRow.units, 2);
  assert.equal(atlasRow.productCost, 6_000);
  assert.equal(atlasRow.deliveryFee, 200);
  assert.equal(atlasRow.courierCost, 120);
  assert.equal(atlasRow.deliveryNet, 80);
  assert.equal(atlasRow.overhead, 2_000);
  assert.equal(atlasRow.actualProfit, 2_080);
  assert.equal(atlasRow.actualUnitCost, 4_060);
  assert.equal(atlasRow.unitProfit, 1_040);

  const orbitRow = result.rows.find((row) => row.productName === "Orbit")!;
  assert.equal(orbitRow.overhead, 1_000);
  assert.equal(orbitRow.actualProfit, 1_040);

  assert.equal(result.totals.units, 3);
  assert.equal(result.totals.actualProfit, 3_120);
  assert.deepEqual(
    result.overheadMonths.map((month) => [month.month, month.pool, month.units, month.perUnit, month.unallocated]),
    [["2026-03", 3_000, 3, 1_000, 0]],
  );
  assert.equal(result.deliveryExpenses, 1_000);
  assert.equal(result.attributedCourier, 180);
  assert.equal(result.unattributedDelivery, 820);

  const narrow = await report.getActualProfitReport({ from: "2026-03-01", to: "2026-03-05" });
  assert.equal(
    narrow.rows.find((row) => row.productName === "Atlas")!.overhead,
    2_000,
    "a narrower report window does not change the order's monthly overhead share",
  );

  const single = await report.getOrderActualProfit({
    order: {
      id: atlas,
      subtotal: 10_000,
      discount: 0,
      deliveryFee: 200,
      courierCost: 120,
    },
    items: [
      {
        id: "atlas-line",
        productName: "Atlas",
        variantLabel: "Steel",
        quantity: 2,
        unitPrice: 5_000,
        lineTotal: 10_000,
        costPrice: 3_000,
      },
    ],
    deliveredAt: "2026-03-05",
  });
  assert.equal(single.overhead, 2_000);
  assert.equal(single.actualProfit, 2_080);
});

test("the report nets partial returns and keeps a returned parcel's loss visible", async () => {
  await addExpense({ category: "Rent", isOverhead: true, amount: 1_000, occurredAt: "2026-03-02" });
  const partial = await addOrder({
    deliveredAt: "2026-03-05T10:00:00Z",
    deliveryFee: 200,
    courierCost: 120,
    lines: [{ productName: "Atlas", variantLabel: "Steel", unitPrice: 5_000, quantity: 2, costPrice: 3_000 }],
  });
  await addReturn(partial, [{ index: 0, quantity: 1, restockedQuantity: 1 }]);
  const full = await addOrder({
    deliveredAt: "2026-03-10T10:00:00Z",
    status: "returned",
    returnedAt: "2026-03-20T10:00:00Z",
    deliveryFee: 100,
    courierCost: 50,
    lines: [{ productName: "Returned", variantLabel: "Steel", unitPrice: 4_000, quantity: 1, costPrice: 2_000 }],
  });
  await addReturn(full, [{ index: 0, quantity: 1, restockedQuantity: 0 }]);
  await addOrder({
    deliveredAt: "2026-03-12T10:00:00Z",
    lines: [{ productName: "Orbit", variantLabel: "Leather", unitPrice: 6_000, quantity: 1, costPrice: 4_000 }],
  });

  const result = await report.getActualProfitReport(MARCH);

  const atlas = result.rows.find((row) => row.productName === "Atlas")!;
  assert.equal(atlas.units, 1, "only the kept unit is sold");
  assert.equal(atlas.productSales, 5_000);
  assert.equal(atlas.productCost, 3_000, "the restocked unit gives its cost back");
  assert.equal(atlas.deliveryFee, 200);
  assert.equal(atlas.courierCost, 120);
  assert.equal(atlas.overhead, 500);
  assert.equal(atlas.actualProfit, 1_580);
  assert.equal(atlas.actualUnitCost, 3_620);

  const orbit = result.rows.find((row) => row.productName === "Orbit")!;
  assert.equal(orbit.units, 1);
  assert.equal(orbit.overhead, 500);
  assert.equal(orbit.actualProfit, 1_500);

  const returns = result.rows.find((row) => row.productName === "Returns & write-offs")!;
  assert.equal(returns.units, 0);
  assert.equal(returns.productCost, 2_000, "the damaged unit keeps its cost");
  assert.equal(returns.courierCost, 50);
  assert.equal(returns.deliveryNet, -50);
  assert.equal(returns.overhead, 0, "a fully returned order carries no overhead");
  assert.equal(returns.actualProfit, -2_050);

  assert.equal(result.totals.units, 2);
  assert.equal(result.totals.productCost, 9_000);
  assert.equal(result.totals.courierCost, 170);
  assert.equal(result.totals.overhead, 1_000);
  assert.equal(result.totals.actualProfit, 1_030);
  assert.equal(result.attributedCourier, 170);
});

test("a month with overhead but no delivered units keeps its pool unallocated", async () => {
  await addExpense({ category: "Rent", isOverhead: true, amount: 500, occurredAt: "2026-04-02" });

  const result = await report.getActualProfitReport(APRIL);

  assert.deepEqual(result.rows, []);
  assert.deepEqual(
    result.overheadMonths.map((month) => [month.pool, month.units, month.perUnit, month.allocated, month.unallocated]),
    [[500, 0, 0, 0, 500]],
  );
});

test("a delivered order with an uncosted line is held back for correction", async () => {
  await addExpense({ category: "Rent", isOverhead: true, amount: 1_000, occurredAt: "2026-03-02" });
  await addOrder({
    deliveredAt: "2026-03-05T10:00:00Z",
    lines: [{ productName: "Legacy", variantLabel: "Steel", unitPrice: 5_000, quantity: 2, costPrice: null }],
  });

  const result = await report.getActualProfitReport(MARCH);

  assert.deepEqual(result.rows, []);
  assert.equal(result.correctionOrders, 1);
  assert.equal(result.correctionUnits, 2);
  assert.equal(result.totals.actualProfit, 0);
});
