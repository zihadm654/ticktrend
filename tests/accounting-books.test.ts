import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { isNull, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import {
  capitalHolders,
  customers,
  holderProfitShares,
  ledgerEntries,
  moneyAccounts,
  orderEvents,
  orderItems,
  orders,
  settings,
} from "../src/db/schema";

let database: typeof import("../src/db");
let ledger: typeof import("../src/lib/accounting/ledger");
let periods: typeof import("../src/lib/accounting/period");
let settingsModule: typeof import("../src/lib/accounting/settings");
let shares: typeof import("../src/lib/accounting/shares");
const project = process.cwd();
let temporary: string;

const CASH = "books-cash";
const HOLDER_ONE = "books-holder-one";
const HOLDER_TWO = "books-holder-two";
const GO_LIVE = "2026-03-01";
const MARCH = { from: "2026-03-01", to: "2026-03-31" };

before(async () => {
  temporary = mkdtempSync(join(tmpdir(), "ttf-accounting-books-"));
  process.chdir(temporary);
  delete process.env.DATABASE_URL;
  Object.assign(process.env, { NODE_ENV: "test" });
  database = await import("../src/db");
  ledger = await import("../src/lib/accounting/ledger");
  periods = await import("../src/lib/accounting/period");
  settingsModule = await import("../src/lib/accounting/settings");
  shares = await import("../src/lib/accounting/shares");
  await migrate(database.db, { migrationsFolder: join(project, "src/db/migrations") });

  await database.db.insert(moneyAccounts).values({ id: CASH, name: "Counter cash", kind: "cash" });
  await database.db.insert(capitalHolders).values([
    { id: HOLDER_ONE, name: "Fixture Owner", ownershipBp: 6_000, profitShareBp: 7_000 },
    { id: HOLDER_TWO, name: "Fixture Partner", ownershipBp: 4_000, profitShareBp: 3_000 },
  ]);
});

beforeEach(async () => {
  await database.db.delete(ledgerEntries).where(sql`${ledgerEntries.reversesId} is not null`);
  await database.db.delete(ledgerEntries).where(isNull(ledgerEntries.reversesId));
  await database.db.delete(holderProfitShares);
  await database.db.delete(settings);
  await database.db.delete(orders);
  await database.db.delete(customers);
  await database.db.insert(settings).values({ key: settingsModule.GO_LIVE_SETTING_KEY, value: GO_LIVE });
});

after(async () => {
  await database?.closeDb();
  process.chdir(project);
  if (temporary) rmSync(temporary, { recursive: true, force: true });
});

const entry = (overrides: Record<string, unknown> = {}) => ({
  occurredAt: "2026-03-10",
  kind: "expense",
  direction: "out",
  amount: 1_000,
  moneyAccountId: CASH,
  actor: "fixture-admin",
  ...overrides,
});

async function seedBooks() {
  await database.db
    .insert(settings)
    .values({ key: settingsModule.GO_LIVE_SETTING_KEY, value: GO_LIVE })
    .onConflictDoUpdate({ target: settings.key, set: { value: GO_LIVE } });
  await ledger.postEntry(entry({ kind: "opening_balance", direction: "in", amount: 100_000 }));
  await ledger.postEntry(
    entry({ kind: "opening_capital", direction: "in", amount: 60_000, holderId: HOLDER_ONE }),
  );
  await ledger.postEntry(entry({ kind: "opening_capital", direction: "in", amount: 40_000, holderId: HOLDER_TWO }));
  await ledger.postEntry(
    entry({ occurredAt: "2026-03-10", kind: "capital_contribution", direction: "in", amount: 5_000, holderId: HOLDER_ONE }),
  );
  await ledger.postEntry(
    entry({ occurredAt: "2026-03-12", kind: "drawing", direction: "out", amount: 2_000, holderId: HOLDER_ONE }),
  );
  await ledger.postEntry(
    entry({ occurredAt: "2026-03-15", kind: "profit_distribution", direction: "out", amount: 3_000, holderId: HOLDER_ONE }),
  );
  await ledger.postEntry(
    entry({ occurredAt: "2026-03-15", kind: "profit_distribution", direction: "out", amount: 1_000, holderId: HOLDER_TWO }),
  );
  await ledger.postEntry(entry({ occurredAt: "2026-03-05", kind: "sale_collection", direction: "in", amount: 20_000 }));
  await ledger.postEntry(entry({ occurredAt: "2026-03-05", kind: "cogs", direction: "out", amount: 12_000 }));
  await ledger.postEntry(entry({ occurredAt: "2026-03-08", kind: "expense", direction: "out", amount: 1_000 }));
}

test("a missing, malformed or backwards period falls back to this month", () => {
  const now = new Date("2026-12-12T10:00:00Z");
  const december = { from: "2026-12-01", to: "2026-12-31" };

  assert.deepEqual(periods.currentMonthPeriod(now), december);
  assert.deepEqual(periods.parsePeriodParams("2026-11-01", "2026-11-30", now), {
    from: "2026-11-01",
    to: "2026-11-30",
  });
  assert.deepEqual(periods.parsePeriodParams("not-a-date", "2026-11-30", now), december);
  assert.deepEqual(periods.parsePeriodParams("2026-12-31", "2026-12-01", now), december);
});

test("a statement defaults to the books' whole life and never claims pre-go-live history", () => {
  const now = new Date("2026-12-12T10:00:00Z");
  assert.deepEqual(periods.statementPeriod(undefined, undefined, GO_LIVE, now), {
    from: GO_LIVE,
    to: "2026-12-12",
  });
  assert.deepEqual(periods.statementPeriod("2026-01-01", "2026-03-15", GO_LIVE, now), {
    from: GO_LIVE,
    to: "2026-03-15",
  });
  assert.deepEqual(periods.statementPeriod("nonsense", undefined, GO_LIVE, now), {
    from: GO_LIVE,
    to: "2026-12-12",
  });
});

test("a holder statement reconciles opening, contributions, drawings, distributions and closing capital", async () => {
  await seedBooks();
  const statement = (await ledger.getHolderStatement(HOLDER_ONE, MARCH))!;

  assert.equal(statement.openingCapital, 60_000);
  assert.equal(statement.contributions, 5_000);
  assert.equal(statement.drawings, 2_000);
  assert.equal(statement.distributions, 3_000);
  assert.equal(statement.closingCapital, 60_000 + 5_000 - 2_000 - 3_000);
  assert.equal(
    statement.openingCapital + statement.contributions - statement.drawings - statement.distributions,
    statement.closingCapital,
  );
  assert.equal(statement.retainedProfit, 3_000, "trading profit 7,000 less the 4,000 distributed");
  assert.equal(statement.profitShareOfRetained, 2_100, "70% of retained profit, computed not posted");
  assert.deepEqual(
    statement.movements.map((movement) => movement.kind).sort(),
    ["capital_contribution", "drawing", "opening_capital", "profit_distribution"],
  );
});

test("a later statement carries earlier capital forward and stops retained profit at its end date", async () => {
  await seedBooks();
  const statement = (await ledger.getHolderStatement(HOLDER_ONE, { from: "2026-03-11", to: "2026-03-12" }))!;

  assert.equal(statement.openingCapital, 65_000, "opening capital plus the contribution before the period");
  assert.equal(statement.contributions, 0);
  assert.equal(statement.drawings, 2_000);
  assert.equal(statement.distributions, 0, "the distribution happened after this statement's end");
  assert.equal(statement.closingCapital, 63_000);
  assert.equal(statement.retainedProfit, 7_000, "profit up to 12 March, before any distribution");
  assert.equal(statement.profitShareOfRetained, 4_900);
});

test("a statement uses the profit share in force at its end date, not today's share", async () => {
  await seedBooks();
  await database.db.insert(holderProfitShares).values([
    { holderId: HOLDER_ONE, profitShareBp: 5_000, effectiveFrom: "2026-03-01" },
    { holderId: HOLDER_ONE, profitShareBp: 7_000, effectiveFrom: "2026-04-01" },
  ]);

  const march = (await ledger.getHolderStatement(HOLDER_ONE, MARCH))!;
  assert.equal(march.profitShareBp, 5_000);
  assert.equal(march.profitShareEffectiveFrom, "2026-03-01");
  assert.equal(march.profitShareOfRetained, 1_500, "50% of the 3,000 retained at the end of March");

  const april = (await ledger.getHolderStatement(HOLDER_ONE, { from: "2026-04-01", to: "2026-04-30" }))!;
  assert.equal(april.profitShareBp, 7_000);
  assert.equal(april.profitShareEffectiveFrom, "2026-04-01");
  assert.equal(april.profitShareOfRetained, 2_100, "70% of the 3,000 retained after March distributions");
});

test("a holder whose history starts later has no share before they joined", async () => {
  await seedBooks();
  await database.db
    .insert(holderProfitShares)
    .values({ holderId: HOLDER_ONE, profitShareBp: 7_000, effectiveFrom: "2026-04-01" });

  const march = (await ledger.getHolderStatement(HOLDER_ONE, MARCH))!;
  assert.equal(march.profitShareBp, 0);
  assert.equal(march.profitShareOfRetained, 0);
});

test("share resolution falls back to the current row only when there is no dated history", async () => {
  await database.db
    .insert(holderProfitShares)
    .values({ holderId: HOLDER_ONE, profitShareBp: 5_000, effectiveFrom: "2026-03-01" });

  assert.deepEqual(await shares.getShareAsOf(database.db, { id: HOLDER_ONE, profitShareBp: 7_000 }, "2026-02-01"), {
    profitShareBp: 0,
    effectiveFrom: null,
  });
  assert.deepEqual(await shares.getShareAsOf(database.db, { id: HOLDER_ONE, profitShareBp: 7_000 }, "2026-03-15"), {
    profitShareBp: 5_000,
    effectiveFrom: "2026-03-01",
  });
  assert.deepEqual(await shares.getShareAsOf(database.db, { id: HOLDER_TWO, profitShareBp: 3_000 }, "2026-01-01"), {
    profitShareBp: 3_000,
    effectiveFrom: null,
  });
});

test("recording a share twice on the same day updates one entry instead of duplicating it", async () => {
  await shares.recordProfitShare(database.db, HOLDER_ONE, 4_000, "2026-03-01");
  await shares.recordProfitShare(database.db, HOLDER_ONE, 4_500, "2026-03-01");

  const rows = await database.db.select().from(holderProfitShares);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].profitShareBp, 4_500);
});

let orderNumber = 0;
async function addDeliveredOrder(
  deliveredAt: string,
  lines: { quantity: number; costPrice: number | null }[],
  status: "delivered" | "returned" = "delivered",
  returnedAt?: string,
) {
  const suffix = ++orderNumber;
  const customerId = `books-customer-${suffix}`;
  const orderId = `books-order-${suffix}`;
  await database.db.insert(customers).values({
    id: customerId,
    name: "Fixture Customer",
    phone: `+88017123456${String(suffix).padStart(2, "0")}`,
  });
  await database.db.insert(orders).values({
    id: orderId,
    orderNumber: `BOOKS-${suffix}`,
    customerId,
    customerName: "Fixture Customer",
    customerPhone: "+8801712345678",
    shippingAddress: { line1: "Fixture Road", area: "Test", city: "Dhaka", zone_id: "zone" },
    deliveryZoneId: "zone",
    deliveryFee: 0,
    subtotal: 10_000,
    total: 10_000,
    paymentMethod: "cod",
    status,
    createdAt: new Date(deliveredAt),
  });
  await database.db.insert(orderItems).values(
    lines.map((line, index) => ({
      orderId,
      productName: "Fixture Watch",
      variantLabel: `Variant ${index + 1}`,
      brandName: "Fixture House",
      unitPrice: 10_000,
      quantity: line.quantity,
      lineTotal: 10_000 * line.quantity,
      costPrice: line.costPrice,
    })),
  );
  await database.db.insert(orderEvents).values({
    orderId,
    type: "status_change",
    fromStatus: "shipped",
    toStatus: "delivered",
    actor: "fixture-admin",
    createdAt: new Date(deliveredAt),
    updatedAt: new Date(deliveredAt),
  });
  if (returnedAt) {
    await database.db.insert(orderEvents).values({
      orderId,
      type: "status_change",
      fromStatus: "delivered",
      toStatus: "returned",
      actor: "fixture-admin",
      createdAt: new Date(returnedAt),
      updatedAt: new Date(returnedAt),
    });
  }
}

test("unknown cost coverage names the delivered orders and units that COGS leaves out", async () => {
  await addDeliveredOrder("2026-03-05T10:00:00Z", [
    { quantity: 2, costPrice: null },
    { quantity: 1, costPrice: 8_000 },
  ]);
  await addDeliveredOrder("2026-03-06T10:00:00Z", [{ quantity: 3, costPrice: null }]);
  await addDeliveredOrder("2026-03-07T10:00:00Z", [{ quantity: 4, costPrice: 8_000 }]);
  await addDeliveredOrder("2026-02-28T10:00:00Z", [{ quantity: 5, costPrice: null }]);

  assert.deepEqual(await ledger.getUnknownCostCoverage(MARCH), { orders: 2, units: 5 });
});

test("unknown cost coverage ignores returned-after-delivery and pre-go-live orders", async () => {
  await addDeliveredOrder("2026-03-05T10:00:00Z", [{ quantity: 2, costPrice: null }]);
  await addDeliveredOrder("2026-03-06T10:00:00Z", [{ quantity: 3, costPrice: null }]);
  await addDeliveredOrder(
    "2026-03-07T10:00:00Z",
    [{ quantity: 4, costPrice: null }],
    "returned",
    "2026-03-08T10:00:00Z",
  );
  await addDeliveredOrder("2026-02-28T10:00:00Z", [{ quantity: 5, costPrice: null }]);

  assert.deepEqual(await ledger.getUnknownCostCoverage({ from: "2026-02-01", to: "2026-03-31" }), {
    orders: 2,
    units: 5,
  });
});
