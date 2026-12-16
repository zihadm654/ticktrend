import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { capitalHolders, customers, expenseCategories, ledgerEntries, moneyAccounts, orderItems, orders } from "../src/db/schema";
import { storeConfig } from "../store.config";

/**
 * Structural guarantees for the accounting tables, driven through a disposable
 * PGlite database migrated from src/db/migrations. Behaviour tests for posting
 * and reports arrive with the module in later tickets.
 */
let database: typeof import("../src/db");
const project = process.cwd();
let temporary: string;

before(async () => {
  temporary = mkdtempSync(join(tmpdir(), "ttf-accounting-schema-"));
  process.chdir(temporary);
  if (process.env.TTF_TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TTF_TEST_DATABASE_URL;
  else delete process.env.DATABASE_URL;
  Object.assign(process.env, { NODE_ENV: "test" });
  database = await import("../src/db");
  await migrate(database.db, { migrationsFolder: join(project, "src/db/migrations") });
  const zone = storeConfig.checkout.deliveryZones[0];
  await database.db.insert(moneyAccounts).values({ id: "cash", name: "Counter cash", kind: "cash" });
  await database.db.insert(capitalHolders).values({ id: "owner", name: "Fixture Owner", ownershipBp: 10000, profitShareBp: 10000 });
  await database.db.insert(expenseCategories).values({ id: "rent", name: "Rent" });
  await database.db.insert(customers).values({ id: "customer", name: "Fixture Customer", phone: "+8801712345678" });
  await database.db.insert(orders).values({
    id: "order", orderNumber: "TTF-9001", customerId: "customer", customerName: "Fixture Customer",
    customerPhone: "+8801712345678",
    shippingAddress: { line1: "Fixture Road", area: "Test", city: "Dhaka", zone_id: zone.id },
    deliveryZoneId: zone.id, deliveryFee: zone.fee, subtotal: 1700, total: 1700 + zone.fee, paymentMethod: "cod",
  });
});
after(async () => {
  if (database) await database.closeDb();
  process.chdir(project);
  if (temporary) rmSync(temporary, { recursive: true, force: true });
});

type EntryInsert = typeof ledgerEntries.$inferInsert;
const entry = (overrides: Partial<EntryInsert> = {}): EntryInsert => ({
  occurredAt: "2026-01-01", kind: "expense", direction: "out", amount: 100,
  affectsCash: true, moneyAccountId: "cash", actor: "fixture-admin", ...overrides,
});
const insertEntry = (overrides: Partial<EntryInsert> = {}) => database.db.insert(ledgerEntries).values(entry(overrides)).returning();

test("every kind accepts only the directions and cash flag the ledger defines", async () => {
  const allowed: Record<EntryInsert["kind"], EntryInsert["direction"][]> = {
    opening_balance: ["in", "out"],
    opening_capital: ["in"],
    opening_stock: ["in"],
    sale_collection: ["in"],
    sale_return: ["out"],
    cogs: ["out"],
    cogs_return: ["in"],
    inventory_purchase: ["out"],
    expense: ["out"],
    capital_contribution: ["in"],
    drawing: ["out"],
    profit_distribution: ["out"],
    adjustment: ["in", "out"],
  };
  const nonCash = new Set<EntryInsert["kind"]>(["cogs", "cogs_return", "opening_capital", "opening_stock"]);
  for (const [kind, directions] of Object.entries(allowed) as [EntryInsert["kind"], EntryInsert["direction"][]][]) {
    for (const direction of directions) {
      const [row] = await insertEntry({ kind, direction, affectsCash: !nonCash.has(kind) });
      assert.equal(row.kind, kind);
      assert.equal(row.direction, direction);
    }
  }
});

test("the database rejects zero and negative amounts", async () => {
  for (const amount of [0, -1]) await assert.rejects(insertEntry({ amount }));
});

test("the cash flag cannot contradict the kind", async () => {
  await assert.rejects(insertEntry({ kind: "cogs", direction: "out", affectsCash: true }));
  await assert.rejects(insertEntry({ kind: "expense", direction: "out", affectsCash: false }));
  await insertEntry({ kind: "cogs", direction: "out", affectsCash: false });
  await insertEntry({ kind: "cogs_return", direction: "in", affectsCash: false });
});

test("the database rejects a direction the kind does not allow", async () => {
  await assert.rejects(insertEntry({ kind: "sale_collection", direction: "out" }));
  await assert.rejects(insertEntry({ kind: "expense", direction: "in" }));
  await insertEntry({ kind: "opening_balance", direction: "in" });
  await insertEntry({ kind: "opening_balance", direction: "out" });
  await insertEntry({ kind: "adjustment", direction: "in" });
  await insertEntry({ kind: "adjustment", direction: "out" });
});

test("holder shares are basis points between 0 and 10000", async () => {
  const holder = (ownershipBp: number, profitShareBp: number) =>
    database.db.insert(capitalHolders).values({ name: crypto.randomUUID(), ownershipBp, profitShareBp });
  for (const [ownershipBp, profitShareBp] of [[10001, 0], [-1, 0], [0, 10001], [0, -1]]) {
    await assert.rejects(holder(ownershipBp, profitShareBp));
  }
  await holder(0, 0);
  await holder(10000, 10000);
});

test("expense categories default to overhead and can opt out", async () => {
  const [overhead] = await database.db
    .insert(expenseCategories)
    .values({ name: `Overhead ${crypto.randomUUID()}` })
    .returning();
  const [delivery] = await database.db
    .insert(expenseCategories)
    .values({ name: `Courier ${crypto.randomUUID()}`, isOverhead: false })
    .returning();
  assert.equal(overhead.isOverhead, true);
  assert.equal(delivery.isOverhead, false);
});

test("an order's courier cost defaults to zero and rejects a negative amount", async () => {
  const [saved] = await database.db
    .select({ courierCost: orders.courierCost })
    .from(orders)
    .where(eq(orders.id, "order"));
  assert.equal(saved.courierCost, 0);
  await assert.rejects(
    database.db.update(orders).set({ courierCost: -1 }).where(eq(orders.id, "order")),
  );
});

test("an expense category cannot be deleted while an entry uses it", async () => {
  const [category] = await database.db.insert(expenseCategories).values({ name: `Category ${crypto.randomUUID()}` }).returning();
  await insertEntry({ expenseCategoryId: category.id });
  await assert.rejects(database.db.delete(expenseCategories).where(eq(expenseCategories.id, category.id)));
});

test("a reversal references the entry it reverses and that entry must exist", async () => {
  const [original] = await insertEntry({ kind: "sale_collection", direction: "in" });
  const [reversal] = await insertEntry({ kind: "sale_collection", direction: "out", reversesId: original.id });
  assert.equal(reversal.reversesId, original.id);
  await assert.rejects(insertEntry({ reversesId: "missing-entry" }));
});

test("an order line requires a non-negative frozen cost", async () => {
  const line = (costPrice: number | null) =>
    database.db.insert(orderItems).values({
      orderId: "order", productName: "Fixture", variantLabel: "Default", brandName: "Fixture",
      unitPrice: 1700, quantity: 1, lineTotal: 1700,
      costPrice: costPrice === null ? sql`null` : costPrice,
    });
  await assert.rejects(line(null));
  const [known] = await line(900).returning();
  assert.equal(known.costPrice, 900);
  await assert.rejects(line(-1));
});
