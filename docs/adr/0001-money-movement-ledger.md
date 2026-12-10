# Accounting is a ledger of money movements, not double-entry bookkeeping

The shop needs expenses, profit, per-wallet balances and each holder's position.
The obvious answer for anything called "accounting" is double-entry: a chart of
accounts, journals, a trial balance, a P&L and a balance sheet. We deliberately
built a **single immutable ledger of money movements** instead — one row per
movement, with a kind, a direction, an amount, a money account and optionally a
holder or an order — and derived every number as a sum over those rows.

The reason is the operator: one person running a shop from a phone, on a free
tier, with no accountant in the loop. Double-entry's value is reconciliation
across many accounts and clerks; its cost is a vocabulary and a control
structure that a solo operator has to learn and maintain. The ledger keeps the
part that actually matters — a history that cannot be quietly rewritten, and
valuable reports that always agree with it — and drops the part that does not.

Escape hatch: every row carries a kind and a date, so exporting to an accountant
(or migrating to double-entry later) is a mapping problem, not a rewrite. That
is what makes this reversible enough to choose.

## Considered options

- **Double-entry** — correct by construction, but its controls solve a
  multi-person reconciliation problem this shop does not have.
- **Spreadsheet export** — no in-app truth, so the dashboard and the books would
  drift apart with nothing to catch it.
- **Manual books** — the same drift, plus re-entering sales the system already
  knows.
