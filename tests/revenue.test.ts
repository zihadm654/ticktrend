import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { customers, orders, type OrderStatus } from "../src/db/schema";

let database: typeof import("../src/db");
let revenue: typeof import("../src/lib/admin/revenue");
const project = process.cwd();
let temporary: string;

before(async () => {
  temporary = mkdtempSync(join(tmpdir(), "ttf-revenue-test-"));
  process.chdir(temporary);
  delete process.env.DATABASE_URL;
  Object.assign(process.env, { NODE_ENV: "test" });
  database = await import("../src/db");
  revenue = await import("../src/lib/admin/revenue");
  await migrate(database.db, { migrationsFolder: join(project, "src/db/migrations") });
  await database.db.insert(customers).values({
    id: "revenue-customer",
    name: "Fixture Customer",
    phone: "+8801712345678",
  });
});

beforeEach(async () => {
  await database.db.delete(orders);
});

after(async () => {
  await database?.closeDb();
  process.chdir(project);
  if (temporary) rmSync(temporary, { recursive: true, force: true });
});

test("range parsing selects monthly only for the exact value", () => {
  assert.equal(revenue.parseRevenueRange("monthly"), "monthly");
  for (const value of [undefined, "", "MONTHLY", "month", "weekly", "yearly"]) {
    assert.equal(revenue.parseRevenueRange(value), "weekly");
  }
});

let orderNumber = 1;
async function addOrder(status: OrderStatus, total: number, createdAt: string) {
  await database.db.insert(orders).values({
    orderNumber: `REV-${orderNumber++}`,
    customerId: "revenue-customer",
    customerName: "Fixture Customer",
    customerPhone: "+8801712345678",
    shippingAddress: { line1: "Fixture Road", area: "Test", city: "Dhaka", zone_id: "zone" },
    deliveryZoneId: "zone",
    deliveryFee: 0,
    subtotal: total,
    total,
    paymentMethod: "cod",
    status,
    createdAt: new Date(createdAt),
  });
}

const dayKey = (date: Date) => date.toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" });

test("weekly series zero-fills both halves and counts confirmed orders onward", async () => {
  const now = new Date("2026-12-10T12:00:00Z");
  await addOrder("confirmed", 100, "2026-12-10T10:00:00Z");
  await addOrder("delivered", 200, "2026-12-09T10:00:00Z");
  await addOrder("shipped", 400, "2026-11-20T10:00:00Z");
  await addOrder("pending", 900, "2026-12-06T09:00:00Z");
  await addOrder("cancelled", 900, "2026-12-08T09:00:00Z");
  await addOrder("returned", 900, "2026-12-07T09:00:00Z");

  const result = await revenue.getRevenueSeries("weekly", now);

  assert.equal(result.range, "weekly");
  assert.equal(result.unit, "day");
  assert.equal(result.series.length, 28);
  assert.equal(dayKey(result.series[0].date), "2026-11-13");
  assert.equal(dayKey(result.series.at(-1)!.date), "2026-12-10");
  assert.equal(result.current.length, 14);
  assert.equal(result.previous.length, 14);
  // Order counts stay "orders placed" like the existing chart; only revenue is confirmed-or-later.
  assert.equal(result.periodOrders, 5);
  assert.equal(result.periodRevenue, 300);
  assert.equal(result.previousRevenue, 400);
  assert.equal(result.change, -0.25);

  const revenueFor = (key: string) => result.series.find((bucket) => dayKey(bucket.date) === key);
  assert.deepEqual(revenueFor("2026-12-10"), {
    date: result.series.at(-1)!.date,
    orders: 1,
    revenue: 100,
  });
  assert.equal(revenueFor("2026-12-09")?.revenue, 200);
  assert.equal(revenueFor("2026-12-01")?.revenue, 0);
  assert.equal(revenueFor("2026-11-20")?.revenue, 400);
});

test("weekly series buckets a late-evening Dhaka order into the current day", async () => {
  const now = new Date("2026-12-10T12:00:00Z");
  await addOrder("confirmed", 500, "2026-12-09T19:00:00Z");

  const result = await revenue.getRevenueSeries("weekly", now);

  assert.equal(dayKey(result.series.at(-1)!.date), "2026-12-10");
  assert.equal(result.series.at(-1)!.revenue, 500);
});

test("empty revenue produces zero buckets and no comparison", async () => {
  const result = await revenue.getRevenueSeries("weekly", new Date("2026-12-10T12:00:00Z"));

  assert.equal(result.series.length, 28);
  assert.ok(result.series.every((bucket) => bucket.orders === 0 && bucket.revenue === 0));
  assert.equal(result.periodOrders, 0);
  assert.equal(result.periodRevenue, 0);
  assert.equal(result.previousRevenue, 0);
  assert.equal(result.change, null);
});

const monthKey = (date: Date) => dayKey(date).slice(0, 7);

test("monthly series buckets by Dhaka month and compares the two halves", async () => {
  const now = new Date("2026-12-10T12:00:00Z");
  await addOrder("confirmed", 1000, "2026-12-05T10:00:00Z");
  // 02:00 on 1 December in Dhaka, even though it is still 30 November in UTC.
  await addOrder("confirmed", 500, "2026-11-30T20:00:00Z");
  await addOrder("confirmed", 2000, "2026-11-15T10:00:00Z");
  await addOrder("confirmed", 3000, "2025-12-15T10:00:00Z");
  await addOrder("delivered", 4000, "2025-01-15T10:00:00Z");
  await addOrder("pending", 900, "2026-12-06T10:00:00Z");
  await addOrder("cancelled", 900, "2026-11-10T10:00:00Z");

  const result = await revenue.getRevenueSeries("monthly", now);

  assert.equal(result.range, "monthly");
  assert.equal(result.unit, "month");
  assert.equal(result.series.length, 24);
  assert.equal(result.current.length, 12);
  assert.equal(result.previous.length, 12);
  assert.equal(monthKey(result.series[0].date), "2025-01");
  assert.equal(monthKey(result.series.at(-1)!.date), "2026-12");
  assert.equal(monthKey(result.current[0].date), "2026-01");
  assert.equal(monthKey(result.previous.at(-1)!.date), "2025-12");
  assert.equal(result.periodRevenue, 3500);
  assert.equal(result.previousRevenue, 7000);
  assert.equal(result.change, -0.5);

  const revenueFor = (key: string) => result.series.find((bucket) => monthKey(bucket.date) === key);
  // The late-UTC order lands in December in Dhaka; the pending order still counts as an order.
  assert.equal(revenueFor("2026-12")?.revenue, 1500);
  assert.equal(revenueFor("2026-12")?.orders, 3);
  assert.equal(revenueFor("2026-11")?.revenue, 2000);
  assert.equal(revenueFor("2026-11")?.orders, 2);
  assert.equal(revenueFor("2026-06")?.revenue, 0);
});

test("monthly window includes the first Dhaka day of the oldest compared month", async () => {
  const now = new Date("2026-12-10T12:00:00Z");
  // 00:30 on 1 January 2025 in Dhaka, still 31 December in UTC.
  await addOrder("confirmed", 250, "2024-12-31T18:30:00Z");

  const result = await revenue.getRevenueSeries("monthly", now);

  assert.equal(monthKey(result.series[0].date), "2025-01");
  assert.equal(result.series[0].revenue, 250);
  assert.equal(result.previousRevenue, 250);
});

test("empty monthly revenue produces zero buckets and no comparison", async () => {
  const result = await revenue.getRevenueSeries("monthly", new Date("2026-12-10T12:00:00Z"));

  assert.equal(result.series.length, 24);
  assert.ok(result.series.every((bucket) => bucket.orders === 0 && bucket.revenue === 0));
  assert.equal(result.periodRevenue, 0);
  assert.equal(result.previousRevenue, 0);
  assert.equal(result.change, null);
});
