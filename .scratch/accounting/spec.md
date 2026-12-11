# Spec: Accounting for a solo shop with a partner's share

## Problem Statement

The admin panel can tell the owner what came in. It cannot tell them what they
kept.

`orders.total` for confirmed-and-later orders is the only financial number the
system produces. It is not cash: with cash on delivery, nothing has arrived when
an order is confirmed. There is no record of what was paid out — rent, courier,
ads, packaging, supplier stock. There is no notion of what the business is worth
or who owns it. `cost_price` exists on the variant but is never frozen onto an
order, so margin for a past sale silently changes whenever a cost price is
edited.

For an owner running the shop alone, that means the honest answer to "did I make
money this month?" lives in a notebook, if anywhere. For an owner with a partner,
it means there is no shared, inspectable record of what each person put in, took
out, and is owed.

## Solution

A private **books** section in the admin panel, gated by a feature flag, built
around one immutable ledger of money movements.

- Every money movement — a collection, an expense, a supplier payment, a capital
  contribution, a drawing, a distribution — is one ledger entry with a date, a
  kind, a direction, an amount and the money account it moved through.
- Every report is a sum over those entries. Nothing financial is stored twice, so
  nothing can drift.
- The headline number is **trading profit** for a chosen period: collections,
  minus the cost of watches delivered in it, minus expenses paid in it.
- **Earned** (confirmed-or-later orders) is shown alongside **collected**, so the
  dashboard's existing revenue figure and the books explain each other instead of
  contradicting each other.
- Cash is tracked per **money account** — cash, bKash, Nagad, bank — because
  knowing you have ৳40,000 and knowing ৳31,000 of it is in bKash are different
  facts.
- **Holders** carry an ownership share and a profit share. The books show what
  each put in, took out, and their share of retained profit, on a printable
  statement that can be handed to a partner without giving them a login.
- Mistakes are never erased: an entry is voided and a reversal posted, and both
  stay visible.
- The books begin on an explicit **go-live date**, with opening balances. History
  before that date is untouched by accounting and stays exactly as it is on the
  dashboard.

## User Stories

1. As a solo shop owner, I want to record an expense in seconds from my phone, so that the books reflect reality without becoming a second job.
2. As a shop owner, I want each expense to name what it was for, when it was paid, and which wallet it left, so that I can answer "where did the money go?" months later.
3. As a shop owner, I want to create my own expense categories, so that the books match how I actually think about my costs instead of a developer's guess.
4. As a shop owner, I want to see trading profit for this month, so that I know whether the shop is actually making money.
5. As a shop owner, I want to choose any date range for the profit figure, so that I can look at a season, a quarter, or the period since my last restock.
6. As a shop owner, I want to see collections and earned orders side by side, so that I understand the gap between what I've sold and what has actually been paid.
7. As a shop owner, I want the gap explained as orders confirmed but not yet delivered, so that I stop worrying that the two numbers disagree.
8. As a phone-based owner, I want to see the current cash balance of every money account, so that I know what I can spend and where it is.
9. As a shop owner, I want to record a supplier payment as an inventory purchase rather than an expense, so that a restock month does not look like a loss.
10. As a shop owner, I want the cost of a delivered watch to be the cost it had when I sold it, so that editing a price today never rewrites last month's profit.
11. As a shop owner, I want an order's collection and its cost to be recorded automatically when it is delivered, so that I do not re-enter sales by hand.
12. As a shop owner, I want a returned order to reverse its money and its cost automatically, so that returns do not quietly inflate my profit.
13. As a shop owner, I want to correct a mistaken entry by voiding it, so that the history stays honest instead of being quietly rewritten.
14. As a shop owner, I want a voided entry and its reversal both visible, so that a partner can see what happened and why.
15. As a shop owner, I want to record what I put into the business and what I took out, so that my own capital is not confused with profit.
16. As a shop owner with a partner, I want to record each holder's ownership share and profit share, so that the split is written down rather than remembered.
17. As a shop owner with a partner, I want the active holders' ownership shares to always total 100%, so that the split can never silently be wrong.
18. As a shop owner with a partner, I want to pay out a distribution and have it split by profit share automatically, so that I do not do arithmetic on a calculator at midnight.
19. As a shop owner with a partner, I want the split to add up to exactly the amount I paid, so that no taka disappears into rounding.
20. As a partner, I want a printable statement showing what I put in, what I drew, and my share of retained profit, so that I can verify my position without asking for a login.
21. As a shop owner, I want to set the date my books begin, so that the accounting section never claims to know history it did not record.
22. As a shop owner, I want to enter opening balances for my wallets and my own capital, so that the books start from the truth rather than from zero.
23. As a shop owner, I want the accounting section to refuse entries dated before go-live, so that the opening position cannot be corrupted later.
24. As a shop owner, I want a permanent marker of when my books begin, so that I never mistake a short history for a bad month.
25. As a shop owner, I want the dashboard's revenue figure to keep working as it does today, so that the new section is additive rather than disruptive.
26. As a shop owner, I want the books hidden entirely when the feature flag is off, so that forking the template gives a store without a money section rather than a broken one.
27. As a shop owner, I want the books to stay out of the public demo entirely, so that a visitor can never see real financial data.
28. As a shop owner, I want every amount in BDT without decimals, formatted the same way everywhere, so that the books read like my bank statement.
29. As a shop owner, I want to see profit and cash as different numbers, so that I do not spend retained profit that is sitting in unsold stock.
30. As a shop owner, I want to see the value of stock at cost alongside my cash, so that I understand where my money actually is.
31. As a shop owner, I want to filter my expenses by month, category and wallet, so that I can find a specific payment without scrolling a year of history.
32. As a shop owner, I want a distribution to appear as one event but be auditable per person, so that I can explain a payout as a single decision.
33. As a shop owner, I want an entry with no cost data to be shown as unknown rather than zero, so that my margin never looks better than it is.
34. As a shop owner, I want every mutation to start from an authenticated admin session, so that nobody can write to my books without a login.
35. As a shop owner, I want invalid amounts, dates and percentages rejected on the server, so that a malformed request cannot corrupt the ledger.
36. As a screen-reader user, I want the books' figures exposed as real tables and headings rather than chart-only, so that I can read them non-visually.
37. As a print user, I want the holder statement to print cleanly on one page, so that I can hand it over on paper.
38. As a shop owner, I want the whole section usable at 360 px, so that I can record an expense while standing at a counter.
39. As a shop owner, I want my seed data to include a small fictional set of books, so that the feature is explorable before I have any real history.
40. As a shop owner, I want the books to survive a database that was migrated up from an existing store, so that turning the feature on never requires a reset.

## Implementation Decisions

**One ledger, one arithmetic path.** Every figure in the section is a sum over
ledger entries. There is no second table of balances and no cached total, so
there is nothing to drift. A ledger entry carries: an occurred-at date, a kind, a
direction (in or out), a strictly positive integer amount in minor units, one
money account, an optional holder, an optional order, an optional expense
category, an optional group id for multi-row events, a note, the acting admin,
and a creation timestamp. There is no `updated_at`: entries are immutable.

**Kinds and what they mean.**

| Kind | Cash | Direction | Profit |
|---|---|---|---|
| `opening_balance` | yes | either | no |
| `opening_capital` | no | in | no |
| `sale_collection` | yes | in | yes |
| `sale_return` | yes | out | yes |
| `cogs` | no | out | yes |
| `cogs_return` | no | in | yes |
| `inventory_purchase` | yes | out | **no** |
| `expense` | yes | out | yes |
| `capital_contribution` | yes | in | no |
| `drawing` | yes | out | no |
| `profit_distribution` | yes | out | no |
| `adjustment` | yes | either | yes |

A stored `affects_cash` boolean is constrained by the database to agree with the
kind, so SQL that sums wallet balances cannot be written against the wrong set.
Trading profit is the sum of the profit-bearing kinds only. This is the rule that
stops a supplier payment being counted twice (once as cash out, once as cost of
goods). See ADR 0002.

**Immutability and correction.** An entry is never updated or deleted. Voiding
sets a voided flag on the original and, in the same transaction, inserts a
**reversal**: the same kind in the opposite direction, carrying a reference back
to the original. Sums deliberately include both rows, so a void nets to zero
without any query needing to know about voiding. A voided entry cannot be voided
twice, and a reversal cannot itself be voided.

A **return** is not a void. A returned order is a real business event, so it posts
the paired kinds — `sale_return` and `cogs_return` — rather than reversing an
entry as if it had been a mistake.

**Orders are the source of truth for sales.** Sales are never entered by hand.
Two things happen in the order pipeline:

1. On confirmation, the variant's current `cost_price` is copied onto every order
   line as a frozen cost. Lines whose variant has no cost price stay null and are
   reported as unknown margin.
2. On delivery, two entries are posted: a `sale_collection` into the money
   account matching the payment method, and a non-cash `cogs` entry for the
   frozen cost total.
3. On return, both are reversed by posting the paired `sale_return` and
   `cogs_return` kinds against the same order, and the existing stock restoration
   already happens. A return is not a void: the sale did happen, then it was
   undone.

Accounting reacts to a status change but never writes order status. It is invoked
from the same single place every status change already goes through.

**Demo mode is a hard skip.** Accounting tables live in the database's
public-only set, never in a visitor sandbox. Consequently, posting and reading are
skipped entirely when demo mode is on, so a sandboxed order transition still
succeeds and no visitor can reach real books. The nav entry and routes are absent
in demo mode and absent when the feature flag is off. This is a deliberate,
tested no-op rather than a fallback.

**Money accounts.** A small table of accounts, each with a name and a kind
(`cash`, `bkash`, `nagad`, `bank`). Cash is seeded one per configured payment
method plus a bank account. Sale collections map payment method to account kind.
Balances are always derived, never stored.

**Holders and percentages.** Percentages are stored as integer basis points,
because money is integers and percentages must not be floats. An active holder's
ownership share and profit share each range 0–10000, and the active holders'
ownership shares must total exactly 10000 — enforced on write, inside a
transaction, not by a check constraint that cannot see other rows. A
distribution is one event: per-holder entries sharing a group id, split from a
total by profit share using largest-remainder rounding so the parts sum exactly to
the total. Individual amounts may then be edited before saving.

**Go-live and opening balances.** A single settings value records the go-live
date. Before it exists, the section shows a setup prompt. Opening balances are
ordinary cash-affecting ledger entries dated on go-live. Opening capital is a
separate non-cash `opening_capital` entry per holder: it records the holders'
claim on the starting position, not a second deposit of the same opening cash.
No entry may be dated earlier.

**Reports.**

- *Collected* — sale collections minus returns, by entry date.
- *Earned* — order value for confirmed-or-later orders, by order creation date,
  matching how the dashboard already counts.
- *Trading profit* — the profit-bearing kinds for the period.
- *Retained profit* — cumulative trading profit minus distributions.
- *Holder position* — opening capital + contributions − drawings − distributions,
  plus their profit-share of retained profit shown separately as a computed
  figure, never a posted entry.
- *Cash* — per money account, from cash-affecting entries.
- *Stock at cost* — reported separately from the ledger figure, because the two
  legitimately disagree once cost prices are edited (ADR 0002).

**Amounts and formatting.** Integers in minor units everywhere, rendered only by
the existing money formatter. No floating-point arithmetic anywhere in the
module, including percentage splits.

**Server actions.** Every mutation is a server action that starts with the admin
guard, parses its arguments with a Zod schema carrying explicit maxima, and
reports failures as a safe message rather than a driver error. Customer-facing
rate limiting does not apply: these are authenticated admin writes.

## Testing Decisions

**What makes a good test here.** Tests assert external behaviour: the numbers a
report returns for a known set of entries, and what happens to those numbers when
an entry is voided, an order is delivered, or a distribution is split. They do not
assert SQL shape, column names, or internal helper calls.

**One seam.** The accounting module's public functions — post, void, balances,
trading profit, holder position, distribution split — are the seam. Every test
drives the feature through them against a disposable database, exactly as the
admin and revenue suites already do. Report pages and forms are thin enough that
they are verified manually at 360 px and desktop rather than duplicated in tests.

**One integration seam, already present.** The order transition function is the
existing seam for order-side effects; the delivered-order posting and the
returned-order reversal are tested by driving real transitions, the way the
sandbox suite already drives confirmation and stock.

**The arithmetic that must be nailed down.** Sign conventions, the exclusion of
inventory purchases and capital movements from profit, the exclusion of non-cash
rows from wallet balances, a void netting to zero, double-void rejection,
largest-remainder distribution splitting summing exactly to its total, and
unknown margin when a frozen cost is null.

**Prior art.** The admin suite for disposable-database module tests, the sandbox
suite for demo-mode no-ops and table classification, and the revenue suite for
period bucketing and Dhaka date boundaries.

**Demo-mode guard.** A test asserts that with demo mode on, delivering an order
writes no accounting rows and raises no error, and that the accounting tables are
classified public-only rather than copied into sandboxes.

## Out of Scope

- Double-entry bookkeeping: no chart of accounts, journals, trial balance, P&L
  statement or balance sheet.
- Tax and VAT lines on sales or expenses; a tax expense can be recorded as an
  ordinary expense category.
- Loans, repayments and interest, in either direction.
- Accrued or unpaid bills ("rent due next week"); only money that moved is
  recorded.
- Partner logins, a read-only role, or per-holder access control. Transparency is
  delivered as a printable statement.
- Period locking or closing. Immutability already protects history.
- Multi-currency, and any currency other than the configured one.
- Bank or bKash statement import and automated reconciliation.
- Automatic accrual of profit share into holder capital.
- Required receipts; attaching an image or reference stays optional.

## Further Notes

The single most important thing to preserve is the difference between **profit**
and **cash**. Stock bought but unsold is cash that has left the wallet and is not
yet an expense; a confirmed order is earned but not collected; retained profit is
owed to holders but still sitting in the business, often as inventory. The
section should make those three gaps legible rather than collapsing them into one
number that flatters the shop.

The second is **drawing versus distribution** — taking your own capital back
versus taking profit. Conflating them is how partner disputes start, and the
statement must keep them apart.

See `docs/adr/0001-money-movement-ledger.md` for why this is not double-entry, and
`docs/adr/0002-stock-purchases-are-inventory.md` for the double-count trap that
shapes the profit rule. Vocabulary is in `GLOSSARY.md`.
