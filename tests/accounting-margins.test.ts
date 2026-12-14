import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { calculateOrderMargin } from "../src/lib/accounting/margins";
import { customers, orderEvents, orderItems, orders, settings } from "../src/db/schema";

let database: typeof import("../src/db");
let marginReport: typeof import("../src/lib/accounting/margin-report");
const project = process.cwd();
let temporary: string;
const GO_LIVE = "2026-03-01";
const MARCH = { from: "2026-03-01", to: "2026-03-31" };

before(async () => {
  temporary = mkdtempSync(join(tmpdir(), "ttf-accounting-margins-"));
  process.chdir(temporary);
  delete process.env.DATABASE_URL;
  Object.assign(process.env, { NODE_ENV: "test" });
  database = await import("../src/db");
  marginReport = await import("../src/lib/accounting/margin-report");
  await migrate(database.db, { migrationsFolder: join(project, "src/db/migrations") });
});

beforeEach(async () => {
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

const line = (overrides: Partial<Parameters<typeof calculateOrderMargin>[0][number]> = {}) => ({
  quantity: 1,
  unitPrice: 1_000,
  lineTotal: 1_000,
  costPrice: 600,
  ...overrides,
});

let orderNumber = 0;
type TestLine = {
  productName: string;
  variantLabel: string;
  unitPrice: number;
  quantity: number;
  costPrice: number | null;
};

async function addOrder(input: {
  deliveredAt: string;
  lines: TestLine[];
  status?: "delivered" | "returned";
  returnedAt?: string;
}) {
  const suffix = ++orderNumber;
  const customerId = `margin-customer-${suffix}`;
  const orderId = `margin-order-${suffix}`;
  const subtotal = input.lines.reduce((total, item) => total + item.unitPrice * item.quantity, 0);
  await database.db.insert(customers).values({
    id: customerId,
    name: "Fixture Customer",
    phone: `+88017123456${String(suffix).padStart(2, "0")}`,
  });
  await database.db.insert(orders).values({
    id: orderId,
    orderNumber: `MARGIN-${suffix}`,
    customerId,
    customerName: "Fixture Customer",
    customerPhone: "+8801712345678",
    shippingAddress: { line1: "Fixture Road", area: "Test", city: "Dhaka", zone_id: "zone" },
    deliveryZoneId: "zone",
    deliveryFee: 0,
    subtotal,
    total: subtotal,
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
      costPrice: item.costPrice,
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
}

test("a known line reports unit and line gross margin from frozen cost", () => {
  const margin = calculateOrderMargin([line({ quantity: 2, lineTotal: 2_000 })]);

  assert.equal(margin.revenue, 2_000);
  assert.equal(margin.knownRevenue, 2_000);
  assert.equal(margin.knownCost, 1_200);
  assert.equal(margin.knownGrossMargin, 800);
  assert.equal(margin.totalUnits, 2);
  assert.equal(margin.unknownUnits, 0);
  assert.equal(margin.hasUnknownCost, false);
  assert.equal(margin.lines[0].unitMargin, 400);
  assert.equal(margin.lines[0].lineMargin, 800);
});

test("an unknown line is marked unknown and excluded from known margin", () => {
  const margin = calculateOrderMargin([line({ costPrice: null })]);

  assert.equal(margin.revenue, 1_000);
  assert.equal(margin.knownRevenue, 0);
  assert.equal(margin.knownCost, 0);
  assert.equal(margin.knownGrossMargin, 0);
  assert.equal(margin.unknownUnits, 1);
  assert.equal(margin.unknownLines, 1);
  assert.equal(margin.hasUnknownCost, true);
  assert.equal(margin.lines[0].lineCost, null);
  assert.equal(margin.lines[0].lineMargin, null);
});

test("a mixed order reports known margin and unknown units separately", () => {
  const margin = calculateOrderMargin([
    line({ quantity: 2, lineTotal: 2_000 }),
    line({ quantity: 3, unitPrice: 700, lineTotal: 2_100, costPrice: null }),
  ]);

  assert.equal(margin.revenue, 4_100);
  assert.equal(margin.knownRevenue, 2_000);
  assert.equal(margin.knownCost, 1_200);
  assert.equal(margin.knownGrossMargin, 800);
  assert.equal(margin.totalUnits, 5);
  assert.equal(margin.unknownUnits, 3);
  assert.equal(margin.unknownLines, 1);
  assert.equal(margin.hasUnknownCost, true);
});

test("a returned order reports zero margin even when its lines had a cost", () => {
  const margin = calculateOrderMargin([line({ quantity: 2, lineTotal: 2_000 })], { returned: true });

  assert.equal(margin.returned, true);
  assert.equal(margin.revenue, 0);
  assert.equal(margin.knownRevenue, 0);
  assert.equal(margin.knownCost, 0);
  assert.equal(margin.knownGrossMargin, 0);
});

test("product margin groups delivered lines and keeps unknown cost separate", async () => {
  await addOrder({
    deliveredAt: "2026-03-05T10:00:00Z",
    lines: [
      { productName: "Atlas", variantLabel: "Steel", unitPrice: 10_000, quantity: 2, costPrice: 6_000 },
      { productName: "Orbit", variantLabel: "Leather", unitPrice: 7_000, quantity: 3, costPrice: null },
    ],
  });
  await addOrder({
    deliveredAt: "2026-03-10T10:00:00Z",
    lines: [{ productName: "Atlas", variantLabel: "Steel", unitPrice: 10_000, quantity: 1, costPrice: 6_000 }],
  });

  const report = await marginReport.getProductMargins(MARCH);

  assert.deepEqual(
    report.rows.map((row) => [
      row.productName,
      row.variantLabel,
      row.units,
      row.sales,
      row.knownCost,
      row.knownMargin,
      row.unknownUnits,
      row.unknownSales,
    ]),
    [
      ["Atlas", "Steel", 3, 30_000, 18_000, 12_000, 0, 0],
      ["Orbit", "Leather", 3, 21_000, 0, 0, 3, 21_000],
    ],
  );
  assert.equal(report.totals.units, 6);
  assert.equal(report.totals.sales, 51_000);
  assert.equal(report.totals.knownCost, 18_000);
  assert.equal(report.totals.knownMargin, 12_000);
  assert.equal(report.totals.unknownUnits, 3);
  assert.equal(report.totals.unknownSales, 21_000);
});

test("product margin excludes pre-go-live deliveries, returned orders and other periods", async () => {
  await addOrder({
    deliveredAt: "2026-02-20T10:00:00Z",
    lines: [{ productName: "Atlas", variantLabel: "Steel", unitPrice: 10_000, quantity: 1, costPrice: 6_000 }],
  });
  await addOrder({
    deliveredAt: "2026-03-05T10:00:00Z",
    status: "returned",
    returnedAt: "2026-03-08T10:00:00Z",
    lines: [{ productName: "Orbit", variantLabel: "Leather", unitPrice: 9_000, quantity: 1, costPrice: 5_000 }],
  });
  await addOrder({
    deliveredAt: "2026-03-10T10:00:00Z",
    lines: [{ productName: "Atlas", variantLabel: "Steel", unitPrice: 10_000, quantity: 1, costPrice: 6_000 }],
  });

  const march = await marginReport.getProductMargins(MARCH);
  assert.equal(march.rows.length, 1);
  assert.equal(march.rows[0].productName, "Atlas");
  assert.equal(march.rows[0].units, 1);
  assert.equal(march.totals.sales, 10_000);
  assert.equal(march.totals.knownMargin, 4_000);

  const april = await marginReport.getProductMargins({ from: "2026-04-01", to: "2026-04-30" });
  assert.deepEqual(april.rows, []);
  assert.equal(april.totals.sales, 0);
});
