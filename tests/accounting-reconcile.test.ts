import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import {
  customers,
  ledgerEntries,
  moneyAccounts,
  orderEvents,
  orderItems,
  orders,
  settings,
  type OrderStatus,
} from "../src/db/schema";
import { GO_LIVE_SETTING_KEY } from "../src/lib/accounting/settings";
import { storeConfig } from "../store.config";

/**
 * Reconciliation is the explicit repair for deliveries that happened while the
 * books were not writing: the order exists, the ledger row does not. These
 * tests build that exact state directly, then drive the public accounting seam.
 */
let database: typeof import("../src/db");
let ledger: typeof import("../src/lib/accounting/ledger");
let orderBooks: typeof import("../src/lib/accounting/orders");
const project = process.cwd();
let temporary: string;

const CASH = "reconcile-cash";
const GO_LIVE = "2026-04-01";
const APRIL = { from: "2026-04-01", to: "2026-04-30" };
const actor = "fixture-admin";

before(async () => {
  temporary = mkdtempSync(join(tmpdir(), "ttf-accounting-reconcile-"));
  process.chdir(temporary);
  delete process.env.DATABASE_URL;
  Object.assign(process.env, { NODE_ENV: "test" });
  database = await import("../src/db");
  ledger = await import("../src/lib/accounting/ledger");
  orderBooks = await import("../src/lib/accounting/orders");
  await migrate(database.db, { migrationsFolder: join(project, "src/db/migrations") });
  await database.db.insert(moneyAccounts).values({ id: CASH, name: "Counter cash", kind: "cash" });
});

beforeEach(async () => {
  storeConfig.features.accounting = true;
  await database.db.delete(ledgerEntries).where(sql`${ledgerEntries.reversesId} is not null`);
  await database.db.delete(ledgerEntries).where(sql`${ledgerEntries.reversesId} is null`);
  await database.db.delete(settings);
  await database.db.delete(orders);
  await database.db.delete(customers);
  await database.db.insert(settings).values({ key: GO_LIVE_SETTING_KEY, value: GO_LIVE });
});

after(async () => {
  storeConfig.features.accounting = true;
  await database?.closeDb();
  process.chdir(project);
  if (temporary) rmSync(temporary, { recursive: true, force: true });
});

let sequence = 1;
type Line = { quantity: number; costPrice: number | null };

async function addOrder(input: {
  status: OrderStatus;
  deliveredAt?: string;
  returnedAt?: string;
  total?: number;
  paymentMethod?: "cod" | "bkash" | "nagad";
  lines?: Line[];
}) {
  const suffix = sequence++;
  const id = `reconcile-order-${suffix}`;
  const customerId = `reconcile-customer-${suffix}`;
  const total = input.total ?? 5_000;
  const lines = input.lines ?? [{ quantity: 1, costPrice: 3_000 }];
  await database.db.insert(customers).values({
    id: customerId,
    name: "Fixture Customer",
    phone: `+880171234${String(suffix).padStart(4, "0")}`,
  });
  await database.db.insert(orders).values({
    id,
    orderNumber: `RECONCILE-${suffix}`,
    customerId,
    customerName: "Fixture Customer",
    customerPhone: "+8801712345678",
    shippingAddress: { line1: "Fixture Road", area: "Test", city: "Dhaka", zone_id: "zone" },
    deliveryZoneId: "zone",
    deliveryFee: 0,
    subtotal: total,
    total,
    paymentMethod: input.paymentMethod ?? "cod",
    status: input.status,
  });
  await database.db.insert(orderItems).values(
    lines.map((line, index) => ({
      orderId: id,
      productName: "Fixture Watch",
      variantLabel: `Variant ${index + 1}`,
      brandName: "Fixture House",
      unitPrice: 5_000,
      quantity: line.quantity,
      lineTotal: 5_000 * line.quantity,
      costPrice: line.costPrice,
    })),
  );
  if (input.deliveredAt) {
    await database.db.insert(orderEvents).values({
      orderId: id,
      type: "status_change",
      fromStatus: "shipped",
      toStatus: "delivered",
      actor,
      createdAt: new Date(`${input.deliveredAt}T10:00:00Z`),
      updatedAt: new Date(`${input.deliveredAt}T10:00:00Z`),
    });
  }
  if (input.returnedAt) {
    await database.db.insert(orderEvents).values({
      orderId: id,
      type: "status_change",
      fromStatus: input.deliveredAt ? "delivered" : "shipped",
      toStatus: "returned",
      actor,
      createdAt: new Date(`${input.returnedAt}T10:00:00Z`),
      updatedAt: new Date(`${input.returnedAt}T10:00:00Z`),
    });
  }
  return { id, total };
}

async function rowsFor(orderId: string) {
  return database.db.select().from(ledgerEntries).where(eq(ledgerEntries.orderId, orderId));
}

const reconcile = () =>
  database.db.transaction((tx) => orderBooks.reconcileOrderBooksInTransaction(tx, actor));

test("a delivered order missing from the books is found, posted on its delivery date, and repaired only once", async () => {
  const order = await addOrder({ status: "delivered", deliveredAt: "2026-04-10" });

  assert.deepEqual(await orderBooks.getUnreconciledSummary(), { orders: 1, total: order.total });
  assert.equal((await ledger.getPeriodTotals(APRIL)).collected, 0);

  assert.deepEqual(await reconcile(), { orders: 1, collections: 1, cogs: 1, returns: 0 });
  const rows = await rowsFor(order.id);
  const sale = rows.filter((row) => row.kind === "sale_collection");
  const cogs = rows.filter((row) => row.kind === "cogs");
  assert.equal(sale.length, 1);
  assert.equal(sale[0].amount, 5_000);
  assert.equal(sale[0].occurredAt, "2026-04-10", "the sale belongs to the delivery month, not today");
  assert.equal(cogs.length, 1);
  assert.equal(cogs[0].amount, 3_000);
  assert.equal(cogs[0].affectsCash, false);

  const totals = await ledger.getPeriodTotals(APRIL);
  assert.equal(totals.collected, 5_000);
  assert.equal(totals.cogs, 3_000);
  assert.equal(totals.tradingProfit, 2_000);

  assert.deepEqual(await reconcile(), { orders: 0, collections: 0, cogs: 0, returns: 0 });
  assert.equal((await rowsFor(order.id)).length, 2);
  assert.deepEqual(await orderBooks.getUnreconciledSummary(), { orders: 0, total: 0 });
});

test("a delivered-then-returned order is reconciled as a sale, a cost and matching returns that net to zero", async () => {
  const order = await addOrder({
    status: "returned",
    deliveredAt: "2026-04-10",
    returnedAt: "2026-04-20",
  });

  assert.deepEqual(await reconcile(), { orders: 1, collections: 1, cogs: 1, returns: 1 });
  const rows = await rowsFor(order.id);
  const kind = (name: string) => rows.filter((row) => row.kind === name);
  assert.equal(kind("sale_collection").length, 1);
  assert.equal(kind("cogs").length, 1);
  assert.equal(kind("sale_return").length, 1);
  assert.equal(kind("sale_return")[0].amount, 5_000);
  assert.equal(kind("sale_return")[0].occurredAt, "2026-04-20");
  assert.equal(kind("cogs_return").length, 1);
  assert.equal(kind("cogs_return")[0].amount, 3_000);

  const totals = await ledger.getPeriodTotals(APRIL);
  assert.equal(totals.collected, 0);
  assert.equal(totals.cogs, 0);
});

test("a return before delivery and a delivery before go-live are never invented into sales", async () => {
  const shippedReturn = await addOrder({ status: "returned", returnedAt: "2026-04-15" });
  const beforeGoLive = await addOrder({ status: "delivered", deliveredAt: "2026-03-20" });

  assert.deepEqual(await orderBooks.getUnreconciledSummary(), { orders: 0, total: 0 });
  assert.deepEqual(await reconcile(), { orders: 0, collections: 0, cogs: 0, returns: 0 });
  assert.equal((await rowsFor(shippedReturn.id)).length, 0);
  assert.equal((await rowsFor(beforeGoLive.id)).length, 0);
});

test("a partially posted order gains only its missing cost row", async () => {
  const order = await addOrder({ status: "delivered", deliveredAt: "2026-04-10" });
  await database.db.insert(ledgerEntries).values({
    occurredAt: "2026-04-10",
    kind: "sale_collection",
    direction: "in",
    amount: 5_000,
    affectsCash: true,
    moneyAccountId: CASH,
    orderId: order.id,
    actor,
  });

  assert.deepEqual(await reconcile(), { orders: 1, collections: 0, cogs: 1, returns: 0 });
  const rows = await rowsFor(order.id);
  assert.equal(rows.filter((row) => row.kind === "sale_collection").length, 1);
  assert.equal(rows.filter((row) => row.kind === "cogs").length, 1);
});

test("a missing frozen cost stays unknown: the sale posts and no cost row is fabricated", async () => {
  const order = await addOrder({
    status: "delivered",
    deliveredAt: "2026-04-10",
    lines: [{ quantity: 2, costPrice: null }],
  });

  assert.deepEqual(await reconcile(), { orders: 1, collections: 1, cogs: 0, returns: 0 });
  assert.equal((await rowsFor(order.id)).filter((row) => row.kind === "cogs").length, 0);
  assert.deepEqual(await ledger.getUnknownCostCoverage(APRIL), { orders: 1, units: 2 });
});

test("a missing wallet aborts the whole repair and writes nothing", async () => {
  const order = await addOrder({
    status: "delivered",
    deliveredAt: "2026-04-10",
    paymentMethod: "bkash",
  });

  await assert.rejects(reconcile(), /No active bkash money account/);
  assert.equal((await rowsFor(order.id)).length, 0);
  assert.deepEqual(await orderBooks.getUnreconciledSummary(), { orders: 1, total: 5_000 });
});
