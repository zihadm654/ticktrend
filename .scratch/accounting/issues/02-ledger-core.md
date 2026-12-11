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

**Status:** ready-for-agent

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
