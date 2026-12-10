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

**Status:** ready-for-agent

- [ ] `pnpm db:generate` produces one migration that applies cleanly to both PGlite and Postgres, and `pnpm db:migrate` leaves no pending changes.
- [ ] The schema exports the four tables, their enums and their types, following the existing naming conventions (snake_case tables and columns, `createId()` primary keys).
- [ ] The database rejects zero and negative amounts, out-of-range basis points, a cash flag that contradicts the kind, and a direction the kind does not allow.
- [ ] `features.accounting` validates as a boolean and defaults to on for this store.
- [ ] Every new table is classified public-only; the sandbox classification test passes without being weakened.
- [ ] `tests/sandbox.test.ts` still passes with demo mode on: creating a sandbox copies the accounting tables nowhere and every existing transition still succeeds.
- [ ] `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.
