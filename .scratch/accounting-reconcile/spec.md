# Spec: Make the books recognise delivered orders

## Problem Statement

The owner delivered 11 orders worth ৳10,856 after the books began, but the books
show ৳0 collected. Starting the books does not backfill deliveries that happened
before the go-live setting existed, and the seed/import path deliberately skips
accounting. The dashboard's earned figure and the books therefore tell two
different stories, and the owner has no way to repair the gap.

The first screen makes it worse. The books and expenses default to the current
Dhaka month, while the missing deliveries and the recorded expenses are in
earlier months. The earned-vs-collected note blames undelivered orders even when
the orders are delivered and simply unposted. The unknown-cost warning suggests
that setting a variant cost will fix past margin, which it will not.

Two smaller defects sit behind the same report:

- Returned-after-delivery orders and deliveries before go-live are counted as
  missing-cost coverage even though they cannot affect the period's COGS.
- Profit shares are not effective-dated, so changing a share silently rewrites
  every past holder statement.

## Solution

An explicit, admin-guarded **reconcile** action finds delivered orders that have
no live sale, cost or return rows and posts the missing rows at their original
event dates. It is idempotent, refuses to invent historical costs, and never runs
automatically when the books start. The books page shows a persistent warning
with the count and value of unposted deliveries and a button to repair them.

The books page also gains a **Since go-live** shortcut, and the expenses page
gains the same shortcut, so the owner can see the whole life of the books without
abandoning the current-month default. Report copy distinguishes "earned but not
collected" from "collected for earlier orders" and explains that a cost price
set today only affects future confirmed orders.

Profit shares become effective-dated. A statement resolves the share that was in
force at its period end, so reprinting an old statement is stable; current
positions and distribution previews keep using the current share. Fresh demo
books seed frozen line costs and reconcile their own delivered orders so the
demo is coherent on first load.

## User Stories

1. As a shop owner, I want the books to warn me when delivered orders are missing from the ledger, so that I do not mistake an incomplete ledger for a bad month.
2. As a shop owner, I want to see how many orders and how much money are missing, so that I can judge whether the gap is large enough to repair now.
3. As a shop owner, I want one explicit button to post the missing sales, so that repair does not require SQL or a developer.
4. As a shop owner, I want the repair to be safe to press twice, so that a double click cannot duplicate a sale.
5. As a shop owner, I want reconciled sales dated when the order was delivered, so that the month they belong to does not move.
6. As a shop owner, I want returned-after-delivery orders reconciled as a sale and a return, so that they net to zero rather than inflating collections.
7. As a shop owner, I want an order returned before delivery left untouched, so that no sale is invented for a parcel that never sold.
8. As a shop owner, I want deliveries before go-live left untouched, so that the books never claim history they did not record.
9. As a shop owner, I want a missing cost left unknown during reconciliation, so that today's variant cost never rewrites yesterday's margin.
10. As a shop owner, I want a partially posted order completed without duplicating its existing rows, so that a half-fixed order becomes whole.
11. As a shop owner, I want a clear message when a wallet is missing, so that I know what to create instead of seeing a generic failure.
12. As a shop owner, I want a failed repair to write nothing, so that a partial reconcile cannot corrupt the ledger.
13. As a shop owner, I want the books page to keep showing the warning until the gap is gone, so that I cannot forget about it.
14. As a shop owner, I want a "Since go-live" view alongside "This month", so that I can see the whole life of the books in one click.
15. As a shop owner, I want the expenses page to offer the same whole-life view, so that older expenses are not hidden by the current month.
16. As a shop owner, I want the earned-vs-collected note to name the real timing difference, so that I stop looking for undelivered orders that do not exist.
17. As a shop owner, I want the unknown-cost note to say that past lines are never rewritten, so that I do not expect a cost edit to fix an old month.
18. As a shop owner, I want unknown-cost coverage to ignore returned and pre-go-live orders, so that the warning names only margin that actually affects the period.
19. As a shop owner, I want an old holder statement to keep the profit share it was printed with, so that a later share change cannot rewrite a past agreement.
20. As a shop owner, I want a statement to name the share it used and the date it was in force, so that the figure is auditable.
21. As a shop owner, I want the statement to hint when today's share differs, so that I understand why an old and a current statement disagree.
22. As a shop owner, I want changing a profit share to take effect today, so that future distributions use the new split.
23. As a shop owner, I want a new holder's share to start when they join, so that they do not receive profit from before their involvement.
24. As a shop owner, I want a legacy store with no share history to keep working, so that migration does not require manual data entry.
25. As a shop owner, I want starting the books to record an initial share for every holder, so that statements have a defined starting point.
26. As a shop owner, I want moving the go-live date while the ledger is empty to move the initial share too, so that setup stays consistent.
27. As a shop owner, I want a fresh demo seed to show delivered sales in the books, so that the feature is explorable without pressing repair first.
28. As a shop owner, I want seeded order lines to keep the cost they were sold at, so that demo COGS is real rather than permanently unknown.
29. As a shop owner, I want seeding twice to change nothing, so that re-running the seed is safe.
30. As a shop owner, I want the repair action to require an admin session even though it is a button, so that no anonymous request can write to my books.
31. As a shop owner, I want every argument and identifier validated on the server, so that a malformed request cannot reach the ledger.
32. As a shop owner, I want the warning and button usable at 360 px, so that I can repair the books from my phone.
33. As a screen-reader user, I want the warning to be a real heading and the button to have a clear label, so that the repair is not a mystery.
34. As a partner, I want statements to stay stable across share changes, so that a past statement remains a fair record.

## Implementation Decisions

**Reconciliation is a module operation, not a report-time side effect.** The
accounting orders module owns detection and posting. Detection looks for orders
with a delivered status event on or after go-live and compares the live ledger
rows that order should have:

- a sale collection when the order total is positive,
- a cost row when the frozen line cost is positive,
- a sale return and a cost return when the order was later returned.

A returned-from-shipped order has no delivered event and is ignored. A delivery
before go-live is ignored. Rows are posted at the original delivered or returned
event date, never today. The actor is the admin who pressed the button.

**Posting is per row kind.** Delivery posting checks the collection and the cost
row independently, so a partially posted order can be completed. A second
reconcile finds nothing and writes nothing. Return posting already checks its
two kinds; reconciliation reuses it after completing the delivery rows. The work
locks each order for update inside one transaction and re-checks before writing.

**Unknown historical cost stays unknown.** Reconciliation never copies today's
variant cost onto an old line and never guesses. If a line has no frozen cost, no
cost row is posted and the unknown-cost warning remains.

**The action is explicit and admin-guarded.** A Server Action starts with the
admin guard, checks the feature flag and go-live, validates no client arguments
(it takes none), and revalidates the books, dashboard, holders and expenses
paths. It returns a safe summary such as "Reconciled 11 orders · ৳10,856
collected." A missing wallet stops the transaction with a message naming the
wallet kind; nothing is written.

**The warning belongs to the books page.** A persistent warning card shows the
number of unposted delivered orders and their sale value whenever any remain. It
is a warning, not an error, because the books are readable and the repair is
optional. The repair control is a client component with a pending state and a
short confirmation dialog; it navigates to the since-go-live view on success so
the owner immediately sees the repaired figures.

**Default periods stay monthly.** The current Dhaka month remains the default for
books and expenses. Both pages add a "Since go-live" link that passes an
explicit range. The books filter keeps its date inputs; the expenses page accepts
a `range=since-go-live` query and shows a matching period label rather than
pretending the month input is authoritative.

**Report copy names the two directions of the gap.** When earned exceeds
collected, the difference is earned but not collected; when collected exceeds
earned, the cash belongs to orders earned before the period. The note also says
that delivery is the collection point. If unposted deliveries exist, the warning
above explains that the gap may include them.

**Unknown-cost coverage is about margin that can change.** It counts only orders
currently delivered, with a delivered event on or after go-live and inside the
period, and only lines whose frozen cost is null. Returned-after-delivery and
pre-go-live orders are excluded.

**Profit-share history is a separate table.** A share entry carries the holder,
the basis points, and the calendar date from which it applies. A unique
`(holder, effective_from)` pair makes same-day saves idempotent. The current
share stays on the holder row for current views, distribution previews and
writes; the history answers "what was the share on this statement's end date?"

**Resolution falls back only for legacy holders.** A helper returns the latest
entry at or before a date. If a holder has no history rows at all, it falls back
to the holder's current share so migrated/test data keeps working. If history
exists but starts after the date, the holder's share is zero for that date, so a
new holder does not receive profit from before they joined.

**History is written when shares change.** Saving a changed profit share upserts
an entry effective today in the same transaction as the holder row. A new holder
gets an entry effective today, or the future go-live date if the books have not
started. An unchanged share writes nothing. Starting the books ensures every
holder has an initial entry at go-live; moving an empty books' go-live date moves
those initial entries.

**Statements resolve at their end date.** A statement returns the resolved share
and uses it for the retained-profit split. It labels the share as at period end
and shows a hint when the current share differs. Current holder positions remain
current and continue to use the holder row.

**Fresh demo books are coherent.** Seeded order lines snapshot the variant cost,
and after the fictional books are created the same reconciliation routine posts
the seeded delivered sales. Seeded holders get initial share entries at the
fictional go-live date. The seed remains idempotent: its accounting marker still
gates the book fixture, and reconciliation itself is a no-op on a second run.

## Testing Decisions

**Good tests drive external behaviour.** They assert what the books report and
which ledger rows exist after a real operation, not how the query is written or
which helper was called. Amounts, dates, order tags and idempotency are observed
through the public accounting functions.

**One seam.** The public accounting module is the seam: reconciliation summary
and posting, period totals, unknown-cost coverage, holder statements and share
resolution. Order setup inserts the same rows the checkout and transition paths
produce, including `order_events`, so the tests exercise the real detection rules.
The Server Action and the page components stay thin and are verified manually.

**Prior art.** `tests/accounting-orders.test.ts` drives real transitions against a
disposable PGlite database; `tests/accounting-books.test.ts` seeds ledger rows and
asserts report arithmetic; `tests/accounting-holders.test.ts` covers distribution
and holder positions; `tests/sandbox.test.ts` enforces table classification.

**What must be nailed down.** A missing sale is found and dated correctly; a
second run is a no-op; delivery-plus-return nets to zero; returned-from-shipped
and pre-go-live deliveries are ignored; a partially posted order is completed;
unknown cost stays unknown; a missing wallet writes nothing; unknown-cost coverage
excludes returned and pre-go-live orders; statements use period-end shares before
and after a change; a holder with no history falls back to the current share;
seeding twice is idempotent.

## Out of Scope

- Automatic backfill when the books start.
- Editing `orders.total`, order line prices or historical costs.
- Attaching a cost to a past order line through the UI.
- Recovering profit-share history from before this migration; the current share
  is treated as effective from the earliest known date (go-live or holder
  creation).
- Period locking, bank reconciliation, or a general ledger import.
- Fixing opening cash versus opening capital; that remains a setup data-entry
  concern.

## Further Notes

This is a repair of the accounting feature, not a new accounting model. The
existing invariants still hold: entries are immutable, sales are posted only by
the order pipeline, reports are sums over entries, COGS comes from frozen line
costs, and pre-go-live history is untouched. Reconciliation is the one explicit
exception to "starting the books does not backfill": the owner asks for it, and
the rows are dated as the events happened.

Vocabulary follows `GLOSSARY.md`: delivered orders are **earned** when they
reach confirmed or later, **collected** only when cash lands, and **COGS** only
from **frozen cost**.
