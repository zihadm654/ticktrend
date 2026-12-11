import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { eq, isNull, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { expenseCategories, ledgerEntries, moneyAccounts } from "../src/db/schema";
import { expenseInputSchema } from "../src/lib/accounting/schema";

let database: typeof import("../src/db");
let ledger: typeof import("../src/lib/accounting/ledger");
const project = process.cwd();
let temporary: string;

const CASH = "expense-cash";
const BKASH = "expense-bkash";
const period = { from: "2026-04-01", to: "2026-04-30" };

before(async () => {
  temporary = mkdtempSync(join(tmpdir(), "ttf-accounting-expenses-"));
  process.chdir(temporary);
  delete process.env.DATABASE_URL;
  Object.assign(process.env, { NODE_ENV: "test" });
  database = await import("../src/db");
  ledger = await import("../src/lib/accounting/ledger");
  await migrate(database.db, { migrationsFolder: join(project, "src/db/migrations") });
  await database.db.insert(moneyAccounts).values([
    { id: CASH, name: "Counter cash", kind: "cash" },
    { id: BKASH, name: "bKash", kind: "bkash" },
  ]);
});

beforeEach(async () => {
  await database.db.delete(ledgerEntries).where(sql`${ledgerEntries.reversesId} is not null`);
  await database.db.delete(ledgerEntries).where(isNull(ledgerEntries.reversesId));
  await database.db.delete(expenseCategories);
});

after(async () => {
  await database?.closeDb();
  process.chdir(project);
  if (temporary) rmSync(temporary, { recursive: true, force: true });
});

async function category(name = "Packaging") {
  const [row] = await database.db
    .insert(expenseCategories)
    .values({ name: `${name} ${crypto.randomUUID()}` })
    .returning();
  return row;
}

const expense = (categoryId: string, overrides: Record<string, unknown> = {}) => ({
  occurredAt: "2026-04-12",
  kind: "expense",
  direction: "out",
  amount: 1_500,
  moneyAccountId: CASH,
  expenseCategoryId: categoryId,
  actor: "fixture-admin",
  ...overrides,
});

test("an expense posts one entry and the list total equals the rows it shows", async () => {
  const packaging = await category();
  const delivery = await category("Delivery");
  await ledger.postEntry(expense(packaging.id));
  await ledger.postEntry(expense(delivery.id, { amount: 500, moneyAccountId: BKASH }));

  const list = await ledger.listEntries({ period, kinds: ["expense"] });
  assert.equal(list.entries.length, 2);
  assert.equal(list.outflow, 2_000);
  assert.equal(list.inflow, 0);
  assert.equal(list.net, 2_000);
  assert.equal(list.entries.reduce((sum, entry) => sum + entry.amount, 0), list.outflow);
  assert.ok(list.entries.every((entry) => entry.kind === "expense" && entry.moneyAccountName));
  assert.ok(list.entries.every((entry) => entry.expenseCategoryName));

  const filtered = await ledger.listEntries({
    period,
    kinds: ["expense"],
    expenseCategoryId: packaging.id,
  });
  assert.equal(filtered.entries.length, 1);
  assert.equal(filtered.net, 1_500);

  const wallet = await ledger.listEntries({ period, kinds: ["expense"], moneyAccountId: BKASH });
  assert.equal(wallet.entries.length, 1);
  assert.equal(wallet.net, 500);
});

test("voiding an expense nets the period total to zero and shows both rows", async () => {
  const packaging = await category();
  const posted = await ledger.postEntry(expense(packaging.id));

  assert.equal((await ledger.listEntries({ period, kinds: ["expense"] })).net, 1_500);
  await ledger.voidEntry(posted.id, { actor: "fixture-admin" });

  const list = await ledger.listEntries({ period, kinds: ["expense"] });
  assert.equal(list.entries.length, 2);
  assert.equal(list.outflow, 1_500);
  assert.equal(list.inflow, 1_500);
  assert.equal(list.net, 0);
  const reversal = list.entries.find((entry) => entry.reversesId === posted.id)!;
  const original = list.entries.find((entry) => entry.id === posted.id)!;
  assert.equal(reversal.direction, "in");
  assert.ok(original.voidedAt);
});

test("malformed amounts are refused by the server schema, not only the form", async () => {
  const packaging = await category();
  for (const amount of [0, -1, 1.5, 2_147_483_648, Number.NaN])
    assert.equal(
      expenseInputSchema.safeParse({ occurredAt: "2026-04-12", expenseCategoryId: packaging.id, moneyAccountId: CASH, amount }).success,
      false,
    );
  await assert.rejects(ledger.postEntry(expense(packaging.id, { amount: 0 })));
});

test("a used category cannot be deleted, and a switched-off category keeps history readable", async () => {
  const used = await category();
  const unused = await category("Unused");
  await ledger.postEntry(expense(used.id));

  await assert.rejects(database.db.delete(expenseCategories).where(eq(expenseCategories.id, used.id)));

  await database.db.update(expenseCategories).set({ isActive: false }).where(eq(expenseCategories.id, used.id));
  const list = await ledger.listEntries({ period, kinds: ["expense"], expenseCategoryId: used.id });
  assert.equal(list.entries.length, 1);
  assert.equal(list.entries[0].expenseCategoryName, used.name);

  await database.db.delete(expenseCategories).where(eq(expenseCategories.id, unused.id));
});

test("every exported expense action verifies the admin session first", () => {
  const source = readFileSync(join(project, "src/lib/accounting/actions.ts"), "utf8");
  const bodies = source.split(/^export async function /m).slice(1);
  assert.ok(bodies.length >= 6);
  for (const body of bodies) {
    const name = body.slice(0, body.indexOf("("));
    const first = body.slice(body.indexOf("{", body.indexOf(")")) + 1).trim().split("\n")[0];
    assert.match(first, /^(const \w+ = )?await requireAdmin\(\);$/, `${name} must start with requireAdmin()`);
  }
});
