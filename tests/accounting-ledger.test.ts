import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { and, eq, isNull, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import {
  brands,
  capitalHolders,
  customers,
  expenseCategories,
  ledgerEntries,
  moneyAccounts,
  orders,
  productVariants,
  products,
  settings,
  type OrderStatus,
} from "../src/db/schema";

let database: typeof import("../src/db");
let ledger: typeof import("../src/lib/accounting/ledger");
let settingsModule: typeof import("../src/lib/accounting/settings");
const project = process.cwd();
let temporary: string;

const CASH = "acct-cash";
const BKASH = "acct-bkash";
const INACTIVE = "acct-inactive";
const HOLDER = "holder-one";
const CATEGORY = "category-packaging";

before(async () => {
  temporary = mkdtempSync(join(tmpdir(), "ttf-accounting-ledger-"));
  process.chdir(temporary);
  delete process.env.DATABASE_URL;
  Object.assign(process.env, { NODE_ENV: "test" });
  database = await import("../src/db");
  ledger = await import("../src/lib/accounting/ledger");
  settingsModule = await import("../src/lib/accounting/settings");
  await migrate(database.db, { migrationsFolder: join(project, "src/db/migrations") });

  await database.db.insert(moneyAccounts).values([
    { id: CASH, name: "Counter cash", kind: "cash" },
    { id: BKASH, name: "bKash", kind: "bkash" },
    { id: INACTIVE, name: "Old wallet", kind: "cash", isActive: false },
  ]);
  await database.db
    .insert(capitalHolders)
    .values({ id: HOLDER, name: "Fixture Owner", ownershipBp: 10000, profitShareBp: 10000 });
  await database.db.insert(expenseCategories).values({ id: CATEGORY, name: "Packaging" });
  await database.db.insert(brands).values({ id: "brand", name: "Fixture House", slug: "fixture-house", brandType: "local" });
  await database.db.insert(products).values({
    id: "product",
    name: "Fixture Watch",
    slug: "fixture-watch",
    brandId: "brand",
    gender: "unisex",
    movement: "automatic",
  });
  await database.db.insert(productVariants).values([
    {
      id: "variant-known",
      productId: "product",
      sku: "sku-known",
      retailPrice: 30_000,
      price: 25_000,
      costPrice: 20_000,
      stockQuantity: 3,
    },
    {
      id: "variant-second",
      productId: "product",
      sku: "sku-second",
      retailPrice: 30_000,
      price: 25_000,
      costPrice: 15_000,
      stockQuantity: 2,
    },
  ]);
});

beforeEach(async () => {
  await database.db.delete(ledgerEntries).where(sql`${ledgerEntries.reversesId} is not null`);
  await database.db.delete(ledgerEntries).where(isNull(ledgerEntries.reversesId));
  await database.db.delete(settings);
  await database.db.delete(orders);
  await database.db.delete(customers);
});

after(async () => {
  await database?.closeDb();
  process.chdir(project);
  if (temporary) rmSync(temporary, { recursive: true, force: true });
});

const entry = (overrides: Partial<Parameters<typeof ledger.postEntry>[0]> & Record<string, unknown> = {}) => ({
  occurredAt: "2026-03-10",
  kind: "expense",
  direction: "out",
  amount: 1_000,
  moneyAccountId: CASH,
  actor: "fixture-admin",
  ...overrides,
});

const period = { from: "2026-03-01", to: "2026-03-31" };

let orderNumber = 1;
async function addOrder(status: OrderStatus, total: number, createdAt: string) {
  const id = `customer-${orderNumber}`;
  await database.db.insert(customers).values({ id, name: "Fixture Customer", phone: `+88017123456${orderNumber++}` });
  await database.db.insert(orders).values({
    orderNumber: `ACC-${orderNumber}`,
    customerId: id,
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

test("COGS moves profit but not cash, and a supplier payment moves cash but not profit", async () => {
  await ledger.postEntry(entry({ kind: "opening_balance", direction: "in", amount: 100_000 }));
  await ledger.postEntry(entry({ kind: "cogs", direction: "out", amount: 30_000 }));

  let cash = (await ledger.getAccountBalances()).find((account) => account.id === CASH)!;
  assert.equal(cash.balance, 100_000);
  let totals = await ledger.getPeriodTotals(period);
  assert.equal(totals.cogs, 30_000);
  assert.equal(totals.tradingProfit, -30_000);

  await ledger.postEntry(entry({ kind: "inventory_purchase", direction: "out", amount: 40_000, moneyAccountId: BKASH }));

  cash = (await ledger.getAccountBalances()).find((account) => account.id === CASH)!;
  assert.equal(cash.balance, 100_000);
  assert.equal((await ledger.getAccountBalances()).find((account) => account.id === BKASH)!.balance, -40_000);
  totals = await ledger.getPeriodTotals(period);
  assert.equal(totals.tradingProfit, -30_000, "a restock is not an expense");
  assert.deepEqual(await ledger.getStockAtCost(), { value: 90_000, units: 5 });
});

test("ledger stock value adds stock and purchases and subtracts delivered cost", async () => {
  await ledger.postEntry(entry({ kind: "opening_stock", direction: "in", amount: 50_000 }));
  await ledger.postEntry(entry({ kind: "inventory_purchase", direction: "out", amount: 40_000 }));
  await ledger.postEntry(entry({ kind: "cogs", direction: "out", amount: 30_000 }));
  await ledger.postEntry(entry({ kind: "cogs_return", direction: "in", amount: 5_000 }));

  assert.equal(await ledger.getLedgerStockValue(), 65_000);
  assert.equal((await ledger.getPeriodTotals(period)).tradingProfit, -25_000);

  const purchase = await ledger.postStockPurchase({
    occurredAt: "2026-01-15",
    moneyAccountId: CASH,
    amount: 8_000,
    actor: "fixture-admin",
  });
  assert.equal(purchase.kind, "inventory_purchase");
  assert.equal(purchase.direction, "out");
  assert.equal(await ledger.getLedgerStockValue(), 73_000);
  assert.equal((await ledger.getPeriodTotals(period)).tradingProfit, -25_000, "stock remains outside profit");
});

test("a void keeps both rows and nets the affected total to zero", async () => {
  const expense = await ledger.postEntry(entry({ amount: 5_000, expenseCategoryId: CATEGORY }));
  assert.equal((await ledger.getPeriodTotals(period)).tradingProfit, -5_000);

  const { original, reversal } = await ledger.voidEntry(expense.id, { actor: "fixture-admin", reason: "Wrong wallet" });

  assert.ok(original.voidedAt);
  assert.equal(original.id, expense.id);
  assert.equal(reversal.kind, expense.kind);
  assert.equal(reversal.direction, "in");
  assert.equal(reversal.amount, expense.amount);
  assert.equal(reversal.reversesId, expense.id);
  assert.equal(reversal.occurredAt, expense.occurredAt);
  assert.equal((await database.db.select().from(ledgerEntries)).length, 2);
  assert.deepEqual(await ledger.getPeriodTotals(period), {
    collected: 0,
    cogs: 0,
    expenses: 0,
    adjustments: 0,
    tradingProfit: 0,
    earned: 0,
    byKind: {
      sale_collection: 0,
      sale_return: 0,
      cogs: 0,
      cogs_return: 0,
      expense: 0,
      adjustment: 0,
    },
  });
});

test("voiding twice, or voiding a reversal, is refused and leaves the history intact", async () => {
  const expense = await ledger.postEntry(entry());
  const { reversal } = await ledger.voidEntry(expense.id, { actor: "fixture-admin" });

  await assert.rejects(ledger.voidEntry(expense.id, { actor: "fixture-admin" }), /already been voided/i);
  await assert.rejects(ledger.voidEntry(reversal.id, { actor: "fixture-admin" }), /reversal cannot be voided/i);
  assert.equal((await database.db.select().from(ledgerEntries)).length, 2);
});

test("trading profit is collections minus COGS and expenses, excluding capital and stock", async () => {
  await ledger.postEntry(entry({ kind: "opening_balance", direction: "in", amount: 200_000 }));
  await ledger.postEntry(entry({ kind: "capital_contribution", direction: "in", amount: 50_000, holderId: HOLDER }));
  await ledger.postEntry(entry({ kind: "sale_collection", direction: "in", amount: 100_000 }));
  await ledger.postEntry(entry({ kind: "cogs", direction: "out", amount: 40_000 }));
  await ledger.postEntry(entry({ kind: "expense", direction: "out", amount: 10_000, expenseCategoryId: CATEGORY }));
  await ledger.postEntry(entry({ kind: "inventory_purchase", direction: "out", amount: 30_000 }));
  await ledger.postEntry(entry({ kind: "drawing", direction: "out", amount: 5_000, holderId: HOLDER }));
  await ledger.postEntry(entry({ kind: "profit_distribution", direction: "out", amount: 3_000, holderId: HOLDER }));
  await ledger.postEntry(entry({ kind: "adjustment", direction: "in", amount: 2_000 }));

  const totals = await ledger.getPeriodTotals(period);
  assert.equal(totals.collected, 100_000);
  assert.equal(totals.cogs, 40_000);
  assert.equal(totals.expenses, 10_000);
  assert.equal(totals.adjustments, 2_000);
  assert.equal(totals.tradingProfit, 52_000);

  const balances = await ledger.getAccountBalances(period);
  assert.equal(balances.find((account) => account.id === CASH)!.balance, 304_000);
  assert.equal(balances.find((account) => account.id === CASH)!.periodMovement, 304_000);
});

test("cash balances exclude non-cash kinds and report a period movement separately", async () => {
  await ledger.postEntry(entry({ occurredAt: "2026-02-20", kind: "opening_balance", direction: "in", amount: 80_000 }));
  await ledger.postEntry(entry({ kind: "cogs", direction: "out", amount: 25_000 }));
  await ledger.postEntry(entry({ kind: "sale_collection", direction: "in", amount: 60_000 }));

  const balances = await ledger.getAccountBalances(period);
  const cash = balances.find((account) => account.id === CASH)!;
  assert.equal(cash.balance, 140_000, "opening balance plus collection, never COGS");
  assert.equal(cash.periodMovement, 60_000, "the opening balance sits before the period");
  assert.equal(balances.find((account) => account.id === INACTIVE)!.balance, 0);
});

test("amounts, directions and references are validated on the server", async () => {
  for (const amount of [0, -1, 1.5, 2_147_483_648])
    await assert.rejects(ledger.postEntry(entry({ amount })), /amount|integer|too_big|greater/i);
  await assert.rejects(ledger.postEntry(entry({ direction: "in" })), /cannot move/i);
  await assert.rejects(ledger.postEntry(entry({ moneyAccountId: INACTIVE })), /inactive/i);
  await assert.rejects(ledger.postEntry(entry({ moneyAccountId: "missing" })), /not found/i);
  await assert.rejects(ledger.postEntry(entry({ holderId: "missing" })), /holder not found/i);
  await assert.rejects(ledger.postEntry(entry({ expenseCategoryId: "missing" })), /category not found/i);
  await assert.rejects(ledger.postEntry(entry({ orderId: "missing" })), /order not found/i);
  await assert.rejects(ledger.postEntry(entry({ kind: "nonsense" })));
});

test("go-live rejects earlier entries but permits the day itself", async () => {
  await database.db
    .insert(settings)
    .values({ key: settingsModule.GO_LIVE_SETTING_KEY, value: "2026-03-15" });

  await assert.rejects(ledger.postEntry(entry({ occurredAt: "2026-03-14" })), /before the books began/i);
  await ledger.postEntry(entry({ occurredAt: "2026-03-15" }));
  await ledger.postEntry(entry({ occurredAt: "2026-03-16" }));

  await database.db.delete(settings);
  await ledger.postEntry(entry({ occurredAt: "2025-01-01" }));
});

test("earned counts confirmed-or-later orders by Dhaka creation date and stops at go-live", async () => {
  await addOrder("confirmed", 120_000, "2026-03-05T10:00:00Z");
  await addOrder("delivered", 80_000, "2026-03-31T10:00:00Z");
  await addOrder("pending", 70_000, "2026-03-10T10:00:00Z");
  await addOrder("cancelled", 90_000, "2026-03-11T10:00:00Z");
  await addOrder("confirmed", 50_000, "2026-02-28T10:00:00Z");

  let totals = await ledger.getPeriodTotals(period);
  assert.equal(totals.earned, 200_000);

  await database.db
    .insert(settings)
    .values({ key: settingsModule.GO_LIVE_SETTING_KEY, value: "2026-03-06" });
  totals = await ledger.getPeriodTotals(period);
  assert.equal(totals.earned, 80_000, "orders created before go-live are excluded");
});

test("grouped entries stay individually auditable and never change profit", async () => {
  const distribution = "group-distribution";
  await ledger.postEntry(entry({ kind: "profit_distribution", amount: 3_000, holderId: HOLDER, groupId: distribution }));
  await ledger.postEntry(entry({ kind: "profit_distribution", amount: 2_000, holderId: HOLDER, groupId: distribution }));

  const rows = await database.db
    .select()
    .from(ledgerEntries)
    .where(and(eq(ledgerEntries.groupId, distribution), eq(ledgerEntries.holderId, HOLDER)));
  assert.equal(rows.length, 2);
  assert.equal((await ledger.getPeriodTotals(period)).tradingProfit, 0);
});
