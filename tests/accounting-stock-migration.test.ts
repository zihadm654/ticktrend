import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { ledgerEntries, moneyAccounts, orderReturns } from "../src/db/schema";

/**
 * A fresh database creates the ledger enum in the same transaction as every
 * later migration, which hides a real upgrade failure: PostgreSQL refuses to
 * use a newly added enum value in the transaction that adds it. This test
 * applies the history up to 0006 first, commits, then applies the stock and
 * return migrations the way an existing store would.
 */
let database: typeof import("../src/db");
const project = process.cwd();
let temporary: string;

before(async () => {
  temporary = mkdtempSync(join(tmpdir(), "ttf-stock-migration-"));
  process.chdir(temporary);
  delete process.env.DATABASE_URL;
  Object.assign(process.env, { NODE_ENV: "test" });
  database = await import("../src/db");

  // Copy the migration history up to 0006 into a throwaway folder and apply it.
  const source = join(project, "src/db/migrations");
  const partial = join(temporary, "migrations-0006");
  mkdirSync(join(partial, "meta"), { recursive: true });
  const journal = JSON.parse(readFileSync(join(source, "meta/_journal.json"), "utf8"));
  const entries = journal.entries.filter(
    (entry: { tag: string }) => Number(entry.tag.slice(0, 4)) <= 6,
  );
  writeFileSync(join(partial, "meta/_journal.json"), JSON.stringify({ ...journal, entries }));
  for (const entry of entries as { tag: string }[])
    copyFileSync(join(source, `${entry.tag}.sql`), join(partial, `${entry.tag}.sql`));
  await migrate(database.db, { migrationsFolder: partial });

  await database.db.insert(moneyAccounts).values({ id: "cash", name: "Counter cash", kind: "cash" });
  await database.db.insert(ledgerEntries).values({
    occurredAt: "2026-01-05",
    kind: "sale_collection",
    direction: "in",
    amount: 5_000,
    affectsCash: true,
    moneyAccountId: "cash",
    actor: "fixture-admin",
    note: "Existing sale",
  });

  // The upgrade a live store actually runs: 0007 and 0008 are both pending and
  // share one transaction.
  await migrate(database.db, { migrationsFolder: source });
});

after(async () => {
  await database?.closeDb();
  process.chdir(project);
  if (temporary) rmSync(temporary, { recursive: true, force: true });
});

test("an existing store keeps its ledger rows through the stock migration", async () => {
  const rows = await database.db.select().from(ledgerEntries);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, "sale_collection");
  assert.equal(rows[0].amount, 5_000);
  assert.equal(rows[0].note, "Existing sale");
});

test("opening stock becomes a non-cash asset after the upgrade", async () => {
  await database.db.insert(ledgerEntries).values({
    occurredAt: "2026-01-01",
    kind: "opening_stock",
    direction: "in",
    amount: 25_000,
    affectsCash: false,
    moneyAccountId: "cash",
    actor: "fixture-admin",
  });

  const [saved] = await database.db
    .select()
    .from(ledgerEntries)
    .where(eq(ledgerEntries.kind, "opening_stock"));
  assert.equal(saved.amount, 25_000);
  assert.equal(saved.affectsCash, false);
});

test("opening stock still cannot move out of a wallet", async () => {
  await assert.rejects(
    database.db.insert(ledgerEntries).values({
      occurredAt: "2026-01-02",
      kind: "opening_stock",
      direction: "out",
      amount: 1_000,
      affectsCash: false,
      moneyAccountId: "cash",
      actor: "fixture-admin",
    }),
  );
});

test("the return tables exist after the upgrade and start empty", async () => {
  assert.deepEqual(await database.db.select().from(orderReturns), []);
});
