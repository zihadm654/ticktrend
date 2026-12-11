# 02: The ledger core

**What to build:** The one module every figure in the feature flows through: post
an entry, void an entry, and read the sums. Nothing above it may compute money
arithmetic for itself.

The module exposes:

- `postEntry` — validates and inserts one entry. Rejects a non-integer or
  non-positive amount, an unknown kind, a direction the kind forbids, an inactive
  money account, a holder or category that does not exist, and a date before
  go-live when a go-live date is set.
- `voidEntry` — marks the original voided and inserts the reversal in one
  transaction: the same kind, the opposite direction, referencing the original.
  Rejects a second void and rejects voiding a reversal.
- `getAccountBalances` — per money account, the cash balance and the cash moved
  in a period.
- `getPeriodTotals` — collected, earned, trading profit, expenses and the
  profit-bearing breakdown for a date range.
- `getStockAtCost` — the catalog's cost × quantity, reported separately from the
  ledger figure.

The kind classification (which kinds carry cash, which carry profit) lives here as
exported constants, not repeated in queries.

**Blocked by:** 01

**Status:** done

- [ ] Posting a `cogs` entry does not change any wallet balance, and posting an
      `inventory_purchase` does not change trading profit.
- [ ] A void leaves both rows in place and nets the affected total to zero.
- [ ] Voiding twice throws; voiding a reversal throws; a failed void leaves the
      original untouched.
- [ ] Trading profit for a known fixture equals collections − COGS − expenses, and
      excludes opening balances, supplier payments, contributions, drawings and
      distributions by construction rather than by filtering at each call site.
- [ ] Wallet balances include every cash-affecting kind and exclude the two
      non-cash kinds.
- [ ] Amounts and percentages are integers throughout; no floating-point
      arithmetic appears in the module.
- [ ] Entries dated before go-live are rejected when go-live is set, and accepted
      when it is not.
- [ ] `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.

## Comments

Landed as `feat(accounting): ledger core with post, void and derived reports`.

- `src/lib/accounting/ledger.ts` owns `postEntry`, `voidEntry`,
  `getAccountBalances`, `getPeriodTotals` and `getStockAtCost`. Every figure is a
  SQL sum over `ledger_entries`; nothing is cached.
- Classification lives in `kinds.ts` and is passed into queries as its exported
  tuples, so no call site re-lists kinds.
- `voidEntry` updates the original with a conditional `voided_at` and inserts the
  reversal in one transaction, using the original's date so a void nets to zero in
  the period that contained the mistake. Double voids and voiding a reversal are
  refused.
- Go-live is a settings row (`accounting.goLiveDate`), read by `settings.ts`.
  Ticket 05 will own writing it; the ledger already rejects earlier dates and
  excludes pre-go-live orders from `earned`.
- `availability.ts` separates the flag/demo check from the ledger so ticket 06 can
  make the order reaction an unconditional no-op without every ledger function
  silently returning fake numbers. Ledger functions throw when unavailable, which
  keeps an accidental call loud.
- Costs are reported as positive amounts subtracted from collections; the
  authoritative `tradingProfit` is the signed sum over `PROFIT_KINDS`.
- `tests/accounting-ledger.test.ts` drives the module through a migrated PGlite
  database: non-cash COGS, restock-is-not-an-expense, void netting, refused
  double-voids, signed profit fixtures, wallet movements, server-side validation,
  go-live boundaries, earned order boundaries and grouped rows.

One reporting choice worth recording: `earned` uses the same confirmed-or-later
status set as the dashboard (`@/lib/admin/revenue`) and buckets by Dhaka calendar
date, so the books and the existing revenue panel explain each other.
