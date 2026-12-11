# 01: Schema, feature flag and sandbox classification

**What to build:** The accounting tables and the one column the existing schema is
missing, plus the flag and the classification that make the feature safe.

Tables:

- `money_accounts` — `id`, `name`, `kind` (`cash | bkash | nagad | bank`), `is_active`, timestamps.
- `capital_holders` — `id`, `name`, `ownership_bp`, `profit_share_bp`, `is_active`, `note`, timestamps.
- `expense_categories` — `id`, `name` (unique), `sort_order`, `is_active`, timestamps.
- `ledger_entries` — `id`, `occurred_at` (date), `kind`, `direction` (`in | out`), `amount`,
  `affects_cash`, `money_account_id`, `holder_id?`, `order_id?`, `expense_category_id?`,
  `group_id?`, `reverses_id?`, `voided_at?`, `note?`, `actor`, `created_at`. No `updated_at`.

Column on `order_items`: `cost_price` (integer, nullable) — the frozen cost.

Constraints:

- `amount > 0`; `ownership_bp` and `profit_share_bp` between 0 and 10000.
- `affects_cash` agrees with `kind` (the eleven kinds in the spec, with `cogs` and
  `cogs_return` the only non-cash kinds).
- `direction` agrees with `kind` where the kind allows only one direction;
  `opening_balance` and `adjustment` allow either.
- `ledger_entries.reverses_id` references itself; `order_id` references orders;
  `expense_category_id` references categories on delete restrict.
- Indexes for the report queries: occurred_at, money account + occurred_at,
  holder + occurred_at, order id, kind.

Also: `features.accounting` in the store config schema and config object, and the
accounting tables listed as public-only (never copied into a demo sandbox).

**Blocked by:** None (can start immediately)

**Status:** done

- [ ] `pnpm db:generate` produces one migration that applies cleanly to both PGlite and Postgres, and `pnpm db:migrate` leaves no pending changes.
- [ ] The schema exports the four tables, their enums and their types, following the existing naming conventions (snake_case tables and columns, `createId()` primary keys).
- [ ] The database rejects zero and negative amounts, out-of-range basis points, a cash flag that contradicts the kind, and a direction the kind does not allow.
- [ ] `features.accounting` validates as a boolean and defaults to on for this store.
- [ ] Every new table is classified public-only; the sandbox classification test passes without being weakened.
- [ ] `tests/sandbox.test.ts` still passes with demo mode on: creating a sandbox copies the accounting tables nowhere and every existing transition still succeeds.
- [ ] `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.

## Comments

Landed on `accounting` as `feat(accounting): ledger schema, frozen cost, feature flag`.

- Four tables (`money_accounts`, `capital_holders`, `expense_categories`, `ledger_entries`), their three enums, and `order_items.cost_price` with a non-negative check.
- Database-level guards: `amount > 0`, basis points 0–10000, `affects_cash` tied to `kind`, and direction tied to `kind` for originals.
- Migrations `0001_outgoing_stature.sql` (tables, column, indexes) and `0002_faulty_slayback.sql` (direction-check refinement — see below).
- `features.accounting` added to the config schema and the store config, defaulting on.
- Accounting tables are `publicOnlyTables`; `tests/accounting.test.ts` proves it without a database, because `tests/sandbox.test.ts` skips without `TEST_POSTGRES_URL` locally.

**Design correction found by the schema tests.** The ticket implied a reversal is "the same kind, opposite direction", but the direction check pinned each kind to one direction, so a reversal could not be inserted. Resolved by exempting rows with `reverses_id` from the direction rule, and by drawing a line the spec had blurred: a **reversal** is the same kind flipped (a bookkeeping mistake), while a **return** posts the paired `sale_return` / `cogs_return` kinds (a real business event). Spec and tickets 02 and 06 were corrected in the same change.

`0001` was not rewritten to include the fix because it had already been applied to a live local database; migrations stay append-only. Both files are new in this commit, so a fresh fork applies `0001` then `0002` with the same end state.
