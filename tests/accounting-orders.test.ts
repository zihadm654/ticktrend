import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { eq, isNull, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import {
  brands,
  customers,
  ledgerEntries,
  moneyAccounts,
  orderEvents,
  orderItems,
  orderReturnItems,
  orderReturns,
  orders,
  productVariants,
  products,
  settings,
} from "../src/db/schema";
import { GO_LIVE_SETTING_KEY } from "../src/lib/accounting/settings";
import { storeConfig } from "../store.config";

/**
 * Order pipeline → ledger. Every test drives the real transition helper, so the
 * sale rows must appear in the same transaction as the status change.
 */
let database: typeof import("../src/db");
let ledger: typeof import("../src/lib/accounting/ledger");
let accountingOrders: typeof import("../src/lib/accounting/orders");
let returns: typeof import("../src/lib/orders/returns");
let helpers: typeof import("../src/lib/orders/transitions");
const project = process.cwd();
let temporary: string;

const CASH = "orders-cash";
const BKASH = "orders-bkash";
const NAGAD = "orders-nagad";
const KNOWN = "orders-known";
const UNKNOWN = "orders-unknown";
const GO_LIVE = "2020-01-01";
const actor = { actor: "fixture-admin" };
const dhakaToday = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" });

before(async () => {
  temporary = mkdtempSync(join(tmpdir(), "ttf-accounting-orders-"));
  process.chdir(temporary);
  delete process.env.DATABASE_URL;
  Object.assign(process.env, { NODE_ENV: "test" });
  database = await import("../src/db");
  ledger = await import("../src/lib/accounting/ledger");
  accountingOrders = await import("../src/lib/accounting/orders");
  returns = await import("../src/lib/orders/returns");
  helpers = await import("../src/lib/orders/transitions");
  await migrate(database.db, { migrationsFolder: join(project, "src/db/migrations") });
  // Model the upgrade path: a store that still has uncosted options and
  // delivered lines waiting for the explicit correction queue.
  await database.db.execute(sql`ALTER TABLE "product_variants" ALTER COLUMN "cost_price" DROP NOT NULL`);
  await database.db.execute(sql`ALTER TABLE "order_items" ALTER COLUMN "cost_price" DROP NOT NULL`);

  await database.db.insert(moneyAccounts).values([
    { id: CASH, name: "Counter cash", kind: "cash" },
    { id: BKASH, name: "bKash", kind: "bkash" },
    { id: NAGAD, name: "Nagad", kind: "nagad" },
  ]);
  await database.db.insert(brands).values({
    id: "orders-brand",
    name: "Fixture House",
    slug: "orders-fixture-house",
    brandType: "local",
  });
  await database.db.insert(products).values({
    id: "orders-product",
    name: "Fixture Watch",
    slug: "orders-fixture-watch",
    brandId: "orders-brand",
    gender: "unisex",
    movement: "automatic",
  });
  await database.db.insert(productVariants).values([
    {
      id: KNOWN,
      productId: "orders-product",
      sku: "ORDERS-KNOWN",
      retailPrice: 15_000,
      price: 10_000,
      costPrice: 6_000,
      stockQuantity: 100,
    },
    {
      id: UNKNOWN,
      productId: "orders-product",
      sku: "ORDERS-UNKNOWN",
      retailPrice: 15_000,
      price: 10_000,
      costPrice: sql`null`,
      stockQuantity: 100,
    },
  ]);
});

beforeEach(async () => {
  storeConfig.features.accounting = true;
  await database.db.delete(ledgerEntries).where(sql`${ledgerEntries.reversesId} is not null`);
  await database.db.delete(ledgerEntries).where(isNull(ledgerEntries.reversesId));
  await database.db.delete(settings);
  await database.db.delete(orders);
  await database.db.delete(customers);
  await database.db
    .update(productVariants)
    .set({ costPrice: 6_000, stockQuantity: 100 })
    .where(eq(productVariants.id, KNOWN));
  await database.db
    .update(productVariants)
    .set({ costPrice: sql`null`, stockQuantity: 100 })
    .where(eq(productVariants.id, UNKNOWN));
  await database.db.insert(settings).values({ key: GO_LIVE_SETTING_KEY, value: GO_LIVE });
});

after(async () => {
  storeConfig.features.accounting = true;
  await database?.closeDb();
  process.chdir(project);
  if (temporary) rmSync(temporary, { recursive: true, force: true });
});

let sequence = 1;
async function pendingOrder(
  method: "cod" | "bkash" | "nagad",
  lines: { variantId: string; quantity: number }[],
) {
  const id = `orders-customer-${sequence}`;
  const subtotal = lines.reduce((sum, line) => sum + 10_000 * line.quantity, 0);
  await database.db.insert(customers).values({
    id,
    name: "Fixture Customer",
    phone: `+880171234${String(sequence++).padStart(4, "0")}`,
  });
  const [order] = await database.db
    .insert(orders)
    .values({
      orderNumber: `ORDERS-${sequence}`,
      customerId: id,
      customerName: "Fixture Customer",
      customerPhone: "+8801712345678",
      shippingAddress: { line1: "Fixture Road", area: "Test", city: "Dhaka", zone_id: "zone" },
      deliveryZoneId: "zone",
      deliveryFee: 70,
      subtotal,
      total: subtotal + 70,
      paymentMethod: method,
    })
    .returning();
  await database.db.insert(orderItems).values(
    lines.map((line) => ({
      orderId: order.id,
      variantId: line.variantId,
      productName: "Fixture Watch",
      variantLabel: "Standard",
      brandName: "Fixture House",
      unitPrice: 10_000,
      quantity: line.quantity,
      lineTotal: 10_000 * line.quantity,
      costPrice: sql`null`,
    })),
  );
  return order;
}

async function deliver(orderId: string) {
  await helpers.transitionOrder(orderId, "confirmed", actor);
  await helpers.transitionOrder(orderId, "packed", actor);
  await helpers.transitionOrder(orderId, "shipped", {
    ...actor,
    courierName: "Fixture Courier",
    trackingId: "FIXTURE-1",
  });
  await helpers.transitionOrder(orderId, "delivered", actor);
}

async function rowsFor(orderId: string) {
  return database.db.select().from(ledgerEntries).where(eq(ledgerEntries.orderId, orderId));
}

async function stockOf(variantId: string) {
  const [row] = await database.db
    .select({ stockQuantity: productVariants.stockQuantity })
    .from(productVariants)
    .where(eq(productVariants.id, variantId));
  return row.stockQuantity;
}

test("confirmation freezes unit cost, and a later variant edit cannot rewrite it", async () => {
  const order = await pendingOrder("cod", [{ variantId: KNOWN, quantity: 2 }]);
  await helpers.transitionOrder(order.id, "confirmed", actor);
  const [before] = await database.db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
  assert.equal(before.costPrice, 6_000);

  await database.db.update(productVariants).set({ costPrice: 9_000 }).where(eq(productVariants.id, KNOWN));
  const [afterEdit] = await database.db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
  assert.equal(afterEdit.costPrice, 6_000);
});

test("delivery posts one collection and one cost row against the order, to cash for COD", async () => {
  const order = await pendingOrder("cod", [{ variantId: KNOWN, quantity: 2 }]);
  await deliver(order.id);
  const rows = await rowsFor(order.id);
  const sale = rows.filter((row) => row.kind === "sale_collection");
  const cogs = rows.filter((row) => row.kind === "cogs");
  assert.equal(sale.length, 1);
  assert.equal(sale[0].amount, order.total);
  assert.equal(sale[0].moneyAccountId, CASH);
  assert.equal(sale[0].affectsCash, true);
  assert.equal(cogs.length, 1);
  assert.equal(cogs[0].amount, 12_000);
  assert.equal(cogs[0].affectsCash, false);

  await assert.rejects(helpers.transitionOrder(order.id, "delivered", actor));
  assert.equal((await rowsFor(order.id)).filter((row) => row.kind === "sale_collection").length, 1);
});

test("bKash and Nagad deliveries land in their own wallets", async () => {
  for (const [method, account] of [
    ["bkash", BKASH],
    ["nagad", NAGAD],
  ] as const) {
    const order = await pendingOrder(method, [{ variantId: KNOWN, quantity: 1 }]);
    await deliver(order.id);
    const sale = (await rowsFor(order.id)).find((row) => row.kind === "sale_collection");
    assert.equal(sale?.moneyAccountId, account);
  }
});

test("a return nets the sale and its cost to zero and restores stock once", async () => {
  const order = await pendingOrder("cod", [{ variantId: KNOWN, quantity: 1 }]);
  await deliver(order.id);
  const deliveredStock = await stockOf(KNOWN);
  await helpers.transitionOrder(order.id, "returned", actor);

  const rows = await rowsFor(order.id);
  const kind = (name: string) => rows.filter((row) => row.kind === name);
  assert.equal(kind("sale_collection").length, 1);
  assert.equal(kind("sale_return").length, 1);
  assert.equal(kind("sale_return")[0].amount, kind("sale_collection")[0].amount);
  assert.equal(kind("cogs").length, 1);
  assert.equal(kind("cogs_return").length, 1);
  assert.equal(kind("cogs_return")[0].amount, kind("cogs")[0].amount);
  assert.equal(await stockOf(KNOWN), deliveredStock + 1);
  await assert.rejects(helpers.transitionOrder(order.id, "returned", actor));
  assert.equal(await stockOf(KNOWN), deliveredStock + 1);
});

test("a partial return refunds only the returned units and restocks only the fit ones", async () => {
  const order = await pendingOrder("cod", [{ variantId: KNOWN, quantity: 2 }]);
  await deliver(order.id);
  const [line] = await database.db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, order.id));
  const deliveredStock = await stockOf(KNOWN);

  const result = await returns.recordOrderReturn(order.id, {
    occurredAt: dhakaToday(),
    reason: "Customer kept one",
    lines: [{ orderItemId: line.id, quantity: 1, restockedQuantity: 1 }],
    actor: "fixture-admin",
  });

  assert.equal(result.fullyReturned, false);
  assert.equal(result.saleReturn, 10_000, "a partial return keeps the delivery fee");
  assert.equal(result.cogsReturn, 6_000);
  assert.equal(await stockOf(KNOWN), deliveredStock + 1);
  const rows = await rowsFor(order.id);
  assert.equal(rows.filter((row) => row.kind === "sale_return").length, 1);
  assert.equal(rows.filter((row) => row.kind === "sale_return")[0].amount, 10_000);
  assert.equal(rows.filter((row) => row.kind === "cogs_return")[0].amount, 6_000);

  const [saved] = await database.db.select().from(orders).where(eq(orders.id, order.id));
  assert.equal(saved.status, "delivered");
  const [header] = await database.db
    .select()
    .from(orderReturns)
    .where(eq(orderReturns.orderId, order.id));
  assert.equal(header.reason, "Customer kept one");
  const items = await database.db
    .select()
    .from(orderReturnItems)
    .where(eq(orderReturnItems.returnId, header.id));
  assert.equal(items.length, 1);
  assert.equal(items[0].quantity, 1);
  assert.equal(items[0].restockedQuantity, 1);

  const events = await database.db
    .select()
    .from(orderEvents)
    .where(eq(orderEvents.orderId, order.id));
  assert.ok(
    events.some((event) => /1 × Fixture Watch \(Standard\), 1 restocked/.test(event.message ?? "")),
  );
});

test("returning the last unit refunds the delivery fee and closes the order once", async () => {
  const order = await pendingOrder("cod", [{ variantId: KNOWN, quantity: 2 }]);
  await deliver(order.id);
  const [line] = await database.db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, order.id));
  const deliveredStock = await stockOf(KNOWN);

  await returns.recordOrderReturn(order.id, {
    occurredAt: dhakaToday(),
    lines: [{ orderItemId: line.id, quantity: 1, restockedQuantity: 1 }],
    actor: "fixture-admin",
  });
  const last = await returns.recordOrderReturn(order.id, {
    occurredAt: dhakaToday(),
    lines: [{ orderItemId: line.id, quantity: 1, restockedQuantity: 1 }],
    actor: "fixture-admin",
  });

  assert.equal(last.fullyReturned, true);
  const rows = await rowsFor(order.id);
  const saleReturns = rows
    .filter((row) => row.kind === "sale_return")
    .reduce((total, row) => total + row.amount, 0);
  const cogsReturns = rows
    .filter((row) => row.kind === "cogs_return")
    .reduce((total, row) => total + row.amount, 0);
  assert.equal(saleReturns, order.total);
  assert.equal(cogsReturns, 12_000);
  assert.equal(await stockOf(KNOWN), deliveredStock + 2);
  const [saved] = await database.db.select().from(orders).where(eq(orders.id, order.id));
  assert.equal(saved.status, "returned");
});

test("a damaged return restocks nothing and keeps its cost", async () => {
  const order = await pendingOrder("cod", [{ variantId: KNOWN, quantity: 1 }]);
  await deliver(order.id);
  const [line] = await database.db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, order.id));
  const deliveredStock = await stockOf(KNOWN);

  const result = await returns.recordOrderReturn(order.id, {
    occurredAt: dhakaToday(),
    reason: "Broken in transit",
    lines: [{ orderItemId: line.id, quantity: 1, restockedQuantity: 0 }],
    actor: "fixture-admin",
  });

  assert.equal(result.fullyReturned, true);
  assert.equal(result.saleReturn, order.total, "the failed parcel still refunds delivery");
  assert.equal(result.cogsReturn, 0, "a damaged watch does not give its cost back");
  assert.equal(await stockOf(KNOWN), deliveredStock);
  const rows = await rowsFor(order.id);
  assert.equal(rows.filter((row) => row.kind === "cogs_return").length, 0);
  assert.equal(
    rows.filter((row) => row.kind === "cogs").reduce((total, row) => total + row.amount, 0),
    6_000,
    "the lost cost stays in COGS",
  );
});

test("a return cannot exceed the units ordered and leaves no rows behind", async () => {
  const order = await pendingOrder("cod", [{ variantId: KNOWN, quantity: 2 }]);
  await deliver(order.id);
  const [line] = await database.db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, order.id));
  const deliveredStock = await stockOf(KNOWN);

  await assert.rejects(
    returns.recordOrderReturn(order.id, {
      occurredAt: dhakaToday(),
      lines: [{ orderItemId: line.id, quantity: 3, restockedQuantity: 3 }],
      actor: "fixture-admin",
    }),
    /only 2 left to return/,
  );

  assert.deepEqual(await returns.getOrderReturns(order.id), []);
  assert.equal(await stockOf(KNOWN), deliveredStock);
  assert.equal((await rowsFor(order.id)).filter((row) => row.kind === "sale_return").length, 0);
});

test("cancelling before delivery posts nothing", async () => {
  const order = await pendingOrder("cod", [{ variantId: KNOWN, quantity: 1 }]);
  await helpers.transitionOrder(order.id, "confirmed", actor);
  await helpers.transitionOrder(order.id, "cancelled", {
    ...actor,
    cancelledReason: "Customer declined",
  });
  assert.equal((await rowsFor(order.id)).length, 0);
});

test("confirmation refuses an option with no cost and freezes nothing", async () => {
  const order = await pendingOrder("cod", [
    { variantId: KNOWN, quantity: 1 },
    { variantId: UNKNOWN, quantity: 1 },
  ]);
  const before = await stockOf(KNOWN);

  await assert.rejects(
    helpers.transitionOrder(order.id, "confirmed", actor),
    /has no purchase cost/,
  );

  const items = await database.db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, order.id));
  assert.ok(items.every((item) => item.costPrice === null));
  assert.equal(await stockOf(KNOWN), before);
  const [savedOrder] = await database.db
    .select()
    .from(orders)
    .where(eq(orders.id, order.id));
  assert.equal(savedOrder.status, "pending");
});

test("switching the feature off leaves the order pipeline and costs exactly as before", async () => {
  storeConfig.features.accounting = false;
  try {
    const order = await pendingOrder("cod", [{ variantId: KNOWN, quantity: 1 }]);
    await deliver(order.id);
    assert.equal((await rowsFor(order.id)).length, 0);
    const [item] = await database.db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
    assert.equal(item.costPrice, null);
    assert.equal((await database.db.select().from(orders).where(eq(orders.id, order.id)))[0].status, "delivered");
  } finally {
    storeConfig.features.accounting = true;
  }
});

test("the ledger reports the delivered sale as collected and every frozen line as cost", async () => {
  const order = await pendingOrder("cod", [{ variantId: KNOWN, quantity: 2 }]);
  await deliver(order.id);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" });
  const totals = await ledger.getPeriodTotals({ from: today, to: today });
  assert.equal(totals.collected, order.total);
  assert.equal(totals.cogs, 12_000);
  const items = await database.db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, order.id));
  assert.ok(items.every((item) => item.costPrice === 6_000));
  const stock = await ledger.getStockAtCost();
  assert.ok(stock.units >= 2);
});

async function legacyDeliveredLine(deliveredAt: string, status: "delivered" | "returned" = "delivered") {
  const order = await pendingOrder("cod", [{ variantId: KNOWN, quantity: 2 }]);
  await database.db
    .update(orders)
    .set({ status })
    .where(eq(orders.id, order.id));
  await database.db.insert(orderEvents).values({
    orderId: order.id,
    type: "status_change",
    fromStatus: "shipped",
    toStatus: "delivered",
    actor: actor.actor,
    createdAt: new Date(deliveredAt),
    updatedAt: new Date(deliveredAt),
  });
  if (status === "returned")
    await database.db.insert(orderEvents).values({
      orderId: order.id,
      type: "status_change",
      fromStatus: "delivered",
      toStatus: "returned",
      actor: actor.actor,
      createdAt: new Date(deliveredAt),
      updatedAt: new Date(deliveredAt),
    });
  const [line] = await database.db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, order.id));
  return { order, line };
}

test("historical correction updates the line, posts COGS at the delivery date and cannot run twice", async () => {
  const { order, line } = await legacyDeliveredLine("2020-06-01T10:00:00Z");
  const queue = await accountingOrders.listCostCorrections();
  assert.equal(queue.length, 1);
  assert.equal(queue[0].lineId, line.id);
  assert.equal(queue[0].deliveredAt, "2020-06-01");

  const result = await accountingOrders.correctLineCost({
    lineId: line.id,
    costPrice: 5_000,
    note: "Invoice found in the paper file.",
    actor: "fixture-admin",
  });
  assert.equal(result.orderId, order.id);

  const [corrected] = await database.db
    .select()
    .from(orderItems)
    .where(eq(orderItems.id, line.id));
  assert.equal(corrected.costPrice, 5_000);
  const cogs = (await rowsFor(order.id)).filter((row) => row.kind === "cogs");
  assert.equal(cogs.length, 1);
  assert.equal(cogs[0].amount, 10_000);
  assert.equal(cogs[0].occurredAt, "2020-06-01");
  assert.equal(cogs[0].note, `Cost correction for ${order.orderNumber}`);

  const audit = await database.db
    .select()
    .from(orderEvents)
    .where(eq(orderEvents.orderId, order.id));
  const system = audit.find((event) => event.type === "system");
  assert.match(system?.message ?? "", /none → 5000 per unit/);
  assert.match(system?.message ?? "", /Invoice found in the paper file/);
  assert.equal(system?.actor, "fixture-admin");

  await assert.rejects(
    accountingOrders.correctLineCost({
      lineId: line.id,
      costPrice: 6_000,
      actor: "fixture-admin",
    }),
    /already has a frozen cost/,
  );
  assert.equal((await rowsFor(order.id)).filter((row) => row.kind === "cogs").length, 1);
  assert.equal((await accountingOrders.listCostCorrections()).length, 0);
});

test("a returned correction updates the line without inventing ledger rows", async () => {
  const { order, line } = await legacyDeliveredLine("2020-06-02T10:00:00Z", "returned");
  const queue = await accountingOrders.listCostCorrections();
  assert.equal(queue.length, 1);
  assert.equal(queue[0].status, "returned");

  const result = await accountingOrders.correctLineCost({
    lineId: line.id,
    costPrice: 4_000,
    actor: "fixture-admin",
  });

  assert.equal(result.ledgerEntryId, null);
  assert.equal((await rowsFor(order.id)).length, 0);
  const [corrected] = await database.db
    .select()
    .from(orderItems)
    .where(eq(orderItems.id, line.id));
  assert.equal(corrected.costPrice, 4_000);
});

test("a pre-go-live correction updates the line without posting a ledger entry", async () => {
  await database.db.delete(settings);
  await database.db.insert(settings).values({ key: GO_LIVE_SETTING_KEY, value: "2021-01-01" });
  const { order, line } = await legacyDeliveredLine("2020-06-01T10:00:00Z");

  const result = await accountingOrders.correctLineCost({
    lineId: line.id,
    costPrice: 4_000,
    actor: "fixture-admin",
  });

  assert.equal(result.ledgerEntryId, null);
  assert.equal((await rowsFor(order.id)).length, 0);
});
