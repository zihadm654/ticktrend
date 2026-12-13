# Decisions

Dated record. Newer decisions supersede older ones; old entries stay.

## 2026-12-10 — Books are a money-movement ledger, not double-entry

Decided against a chart of accounts, journals, trial balance and balance sheet.
Every money movement is one immutable row; every report is a sum over rows. The
operator is one person on a phone, so the controls of double-entry solve a
problem the shop does not have. Escape hatch to an accountant is a mapping, not a
rewrite. See `../../docs/adr/0001-money-movement-ledger.md`.

## 2026-12-10 — Stock purchases are inventory, not expense

Supplier payments move cash and stock, and never touch trading profit. Cost is
recognised as COGS at delivery from a cost frozen onto the order line at
confirmation. Prevents the restock month that looks like a loss. See
`../../docs/adr/0002-stock-purchases-are-inventory.md`.

## 2026-12-10 — Profit and cash are different headline questions

Collected is the headline; earned is shown beside it; trading profit is
collections − COGS − expenses paid. Inventory purchases and capital movements are
excluded from profit by kind, not by ad-hoc filters. See the kinds table in
`../spec.md`, Implementation Decisions.

## 2026-12-10 — Immutable entries, corrections by reversal

An entry is never updated or deleted. Voiding flags the original and inserts an
opposite-direction reversal in the same transaction; sums include both so a void
nets to zero with no query needing to know about voiding. Chosen because a
history that can be quietly rewritten cannot be shown to a partner.

## 2026-12-10 — Accounting never enters a demo sandbox

Accounting tables are public-only. With demo mode on, posting and reading are
skipped entirely, so a visitor's sandboxed order transition still succeeds and no
visitor can reach real books. Chosen over copying the tables because copying
would put a real store's finances into every visitor sandbox.

## 2026-12-10 — Transparency is a printable statement, not a login

No read-only role, no second auth path. A partner is given a printed or PDF'd
statement. Keeps the single-admin model in the spec intact. See user story 20 in
`../spec.md`.

## 2026-12-10 — Percentage splits use largest-remainder rounding

A distribution splits by profit share and must sum exactly to the total. Integer
basis points and largest-remainder allocation, no floats, consistent with the
repo's money invariant.

## 2026-12-11 — Opening capital is its own non-cash kind

Opening capital uses `opening_capital`, not `capital_contribution`. A
contribution moves cash into a wallet, while opening capital is the holders'
claim on the starting position already recorded by the opening balances. Reusing
the contribution kind would either double-count the opening cash or need a lying
`affects_cash` flag, which the database check forbids. Later contributions stay
the cash-moving `capital_contribution`; holder position adds both.

## 2026-12-12 — A return happens after delivery

`delivered` now allows `returned`. The accounting contract says a return is a
real event that nets a delivered sale to zero, which is impossible if delivery
is terminal. Returns from `shipped` still work as refused parcels and post
nothing, because no cash was collected in the books. The general order spec and
tests were updated with the same transition.

## 2026-12-12 — A statement has a period, capital is continuous

The printable statement defaults to go-live through today, but accepts any
range. Its opening figure is capital brought forward, not a fresh opening-balance
entry: closing capital is the running sum through the range's end, and prior
contributions, drawings and distributions are folded into the opening line. That
keeps the statement's own arithmetic closed and stops a chosen range from hiding
earlier owner money.

## 2026-12-12 — Unknown cost is reported, never zero

COGS contains only frozen known costs, so a null cost line would silently make
margin look better. `getUnknownCostCoverage` reads delivered order events in the
period and counts the null-cost lines, which catches a fully unknown order that
posts no COGS row at all. The books page warns with the affected order and unit
counts, and the stock panel names in-stock units that have no cost price.

## 2026-12-13 — A printed statement keeps its columns

The print viewport is narrower than the card-table breakpoint, so a statement
would inherit the mobile card layout and waste a page. Print CSS restores the
two-column detail rows and a real table, and clears the shell's `100vh` minimum
height so no blank page trails the statement. The seeded statement now prints on
one A4 or Letter page.
