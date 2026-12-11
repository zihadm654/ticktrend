import assert from "node:assert/strict";
import { test } from "node:test";
import { getTableName } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/pg-core";
import * as s from "../src/db/schema";
import { storeConfig, storeConfigSchema, validateStoreConfig } from "../store.config";

/**
 * DB-free checks for the accounting foundation. The structural constraint tests
 * live in accounting-schema.test.ts; this file deliberately imports no database
 * client so classification and the flag stay cheap and always run.
 */

test("accounting tables are public-only, never copied into a demo sandbox", () => {
  const publicOnly = new Set<string>(s.publicOnlyTables.map(getTableName));
  const sandboxed = new Set<string>(s.sandboxTables.map(getTableName));
  for (const table of [s.moneyAccounts, s.capitalHolders, s.expenseCategories, s.ledgerEntries]) {
    const name = getTableName(table);
    assert.ok(publicOnly.has(name), `${name} must be in publicOnlyTables`);
    assert.equal(sandboxed.has(name), false, `${name} must not be in sandboxTables`);
  }
});

test("ledger_entries declares the report indexes", () => {
  const names = getTableConfig(s.ledgerEntries).indexes.map((entry) => entry.config.name).sort();
  assert.deepEqual(names, [
    "ledger_entries_account_occurred_idx",
    "ledger_entries_holder_occurred_idx",
    "ledger_entries_kind_idx",
    "ledger_entries_occurred_idx",
    "ledger_entries_order_idx",
  ]);
});

test("features.accounting validates as a boolean and defaults to on for this store", () => {
  assert.equal(storeConfig.features.accounting, true);
  assert.doesNotThrow(validateStoreConfig);
  const broken = { ...storeConfig, features: { ...storeConfig.features, accounting: "yes" } };
  assert.equal(storeConfigSchema().safeParse(broken).success, false);
});
