# Spec: Actual profit after product, delivery and overhead costs

## Problem Statement

The shop can record a purchase cost per product option, but the cost is optional.
When it is missing, order lines freeze no cost and the books describe the result
as an "unknown" margin. The owner wants that state gone: every product option
must have a real purchase cost, and an order must never be confirmed without one.

The profit the owner sees is still gross margin. It subtracts the purchase cost
from the selling price but ignores what the parcel actually cost to send and what
the shop spends on rent, electricity, salaries and similar running costs. The
owner cannot answer the practical question: after paying for the watch, the
courier and a share of the shop's overhead, did this product or this order
actually make money?

Delivery bills and utility bills are already recorded in the ledger as expenses,
but they are only shop-level figures. Nothing links them back to the units that
earned or lost money, and entering a courier cost per order without a deliberate
rule would risk subtracting the same money twice.

## Solution

Make the product option's purchase cost required. Remove the "unknown cost"
state from the admin, the order detail and the books. A legacy delivered line
with no frozen cost is shown as a **cost correction required** item, not as an
unknown or zero margin; an admin corrects it explicitly, with an audit record and
the missing cost of goods posted at the delivery date.

Add an actual courier cost to each order, separate from the delivery fee charged
to the customer. Add an "overhead" flag to expense categories so the ledger can
distinguish running costs from delivery costs.

Then report **actual profit**:

- purchase cost per unit;
- plus the order's courier cost share;
- plus an overhead share allocated from the running costs recorded in the ledger;
- subtracted from what the customer actually paid.

The ledger remains the source of truth for cash and trading profit. Actual profit
is an order-derived operational view. Owner shares and distributions continue to
use the ledger's trading profit, so this feature does not change what owners are
paid.

## User Stories

1. As a shop owner, I want every product option to require a purchase cost, so that no sale can enter the books without a real cost.
2. As a shop owner, I want the product editor to refuse an empty cost, so that I cannot accidentally publish an uncosted option.
3. As a shop owner, I want the cost field to show the margin while I type, so that I can price a watch before saving it.
4. As a shop owner, I want a cost above the selling price to warn me but still save, so that a deliberate loss leader is not blocked.
5. As a shop owner, I want confirmation to refuse a variant with no cost, so that an order never freezes an unknown cost.
6. As a shop owner, I want storefront catalog queries to keep hiding cost, so that customers never see my buying price.
7. As a shop owner, I want stock at cost to always be a real value, so that I no longer see an "unknown units" warning.
8. As a shop owner, I want delivered lines that already have no frozen cost to appear in a correction queue, so that I can repair old history deliberately.
9. As a shop owner, I want to enter the missing cost for a historical line, so that its margin becomes real.
10. As a shop owner, I want the correction to post the missing cost of goods at the delivery date, so that the books stay in the right period.
11. As a shop owner, I want the correction to leave an audit record naming the old and new cost, so that nobody can quietly rewrite history.
12. As a shop owner, I want a correction to be idempotent, so that re-running it cannot post the same cost twice.
13. As a shop owner, I want to record the actual courier cost per order, so that delivery is not treated as free.
14. As a shop owner, I want the courier cost to be separate from the delivery fee charged to the customer, so that I can see whether delivery itself made or lost money.
15. As a shop owner, I want a zero courier cost to be allowed, so that pickup or free delivery is not blocked.
16. As a shop owner, I want to edit the courier cost on an order after delivery, so that a late courier bill can be corrected.
17. As a shop owner, I want expense categories to say whether they count as overhead, so that rent and salaries are allocated but courier bills are not counted twice.
18. As a shop owner, I want a seeded "Courier" category marked as non-overhead, so that a fresh store starts with the right rule.
19. As a shop owner, I want the period overhead pool to be the ledger's running-cost expenses, so that actual profit is tied to real payments.
20. As a shop owner, I want overhead allocated across delivered units, so that every unit carries a fair share.
21. As a shop owner, I want the overhead allocation to add up exactly to the pool, so that rounding never creates or destroys money.
22. As a shop owner, I want overhead allocated within the delivery month, so that an order's actual profit does not change when I change the report filter.
23. As a shop owner, I want a month with overhead but no delivered units to show the pool as unallocated, so that the report does not invent a per-unit figure.
24. As a shop owner, I want an order's actual profit to use what the customer paid, so that discounts and the delivery fee are included honestly.
25. As a shop owner, I want the order discount split across its lines by value, so that product profit reflects the price actually paid.
26. As a shop owner, I want the delivery fee and courier cost split per unit, so that a multi-watch parcel is attributed consistently.
27. As a shop owner, I want each line's actual profit to add up to the order's actual profit, so that the report never disagrees with itself.
28. As a shop owner, I want a returned order to report zero actual profit, so that a returned watch does not look profitable.
29. As a shop owner, I want pre-go-live deliveries excluded, so that actual profit agrees with the books' start date.
30. As a shop owner, I want a product/option report showing units, sales, purchase cost, delivery contribution, overhead and actual profit, so that I can see which watches really earn.
31. As a shop owner, I want the report to show actual unit cost, so that I can compare a fully loaded cost with the selling price.
32. As a shop owner, I want the report to show unattributed delivery cost, so that a bulk courier bill does not disappear.
33. As a shop owner, I want actual profit shown beside ledger trading profit with an explanation of the difference, so that I do not confuse the two.
34. As a shop owner, I want the ledger's trading profit to keep its meaning, so that adding actual profit does not change cash or distributions.
35. As a shop owner, I want owner shares and distributions to keep using trading profit, so that the allocation basis does not move silently.
36. As a partner, I want the actual-profit report to be labelled order-derived, so that I know it is not a ledger balance.
37. As a shop owner, I want the correction queue, courier field, overhead flag and actual-profit panels to work at 360 px, so that I can use them from the shop.
38. As a screen-reader user, I want required-cost errors and actual-profit figures labelled clearly, so that the feature is usable without sight.
39. As a developer, I want missing cost to be an explicit correction state rather than a null margin, so that the codebase keeps one honest rule for incomplete data.
40. As a developer, I want the cost constraints tightened only after the correction queue is clear, so that a migration cannot fail halfway through a deploy.

## Implementation Decisions

**Cost is required for product options.** The admin variant schema accepts a
non-negative integer cost and no null. The product editor starts a new option
with an empty field but refuses to save until a cost is entered. The database
column becomes `NOT NULL` once legacy data is clean. Confirmation checks the
variant cost and refuses an order whose option still has none.

**Legacy order lines are a correction queue, not unknown margin.** Delivered
order lines with a null frozen cost are listed in an admin-only correction view.
Applying a correction updates that line, posts a cost-of-goods entry at the
delivery date, and writes an audit row naming the old and new cost and the actor.
A unique correction per line makes retries safe. Lines delivered before go-live
are updated but never post a ledger entry, because the books exclude that period.

**Courier cost is an order attribution field.** Each order carries an actual
courier cost in minor units, defaulting to zero, editable by an admin. It is not
a second ledger expense; courier bills already live in the ledger. It is never
shown to customers.

**Expense categories carry an overhead flag.** Running costs default to counting
as overhead; the delivery category is seeded with the flag off. The overhead pool
for a month is the ledger's expense rows in that month whose category counts as
overhead, net of reversals. This keeps courier bills out of the overhead pool
while the per-order courier cost carries them into actual profit.

**Actual profit is calculated per order and split across lines.** For a delivered
order:

```text
product sales   = order subtotal − discount
delivery net    = delivery fee charged − actual courier cost
product cost    = Σ frozen line cost × quantity
overhead share  = the order's share of its delivery month's overhead pool
actual profit   = product sales + delivery net − product cost − overhead share
```

Line allocation uses integer largest-remainder maths:

- discount is split by line value;
- delivery fee, courier cost and overhead are split by quantity;
- the line shares sum exactly to the order figures.

A returned order reports zero actual profit. Deliveries before go-live and
cancelled or pending orders are excluded from the report.

**Overhead is allocated within the delivery month.** The pool for a month is
divided across that month's delivered orders by units. This keeps an order's
actual profit stable regardless of the report window. When a report spans
several months, each month's pool is allocated separately and the report sums
the selected orders' shares. A month with no delivered units leaves its pool
unallocated and says so.

**The actual-profit report is order-derived, not the ledger.** The books page
shows ledger trading profit and actual profit side by side with a short note
explaining timing and unattributed delivery. Owner shares, retained profit and
distributions stay on the ledger's trading profit. The report also shows
unattributed delivery cost: delivery-category expenses in the period minus the
sum of attributed courier costs.

**Cost correction is explicit.** There is no automatic backfill from today's
variant cost. A historical line stays in the correction queue until an admin
supplies its cost. This amends the "never rewrite a frozen cost" invariant only
for an audited correction, and the audit row is the evidence.

**Remove the unknown vocabulary.** Stock at cost, order detail, books panels and
the margin modules stop saying "unknown cost." A line with no cost is either
impossible for a new order or belongs to the correction queue. Reports never
value a missing cost at zero.

## Testing Decisions

**Test external behaviour at the highest existing seams.** Admin schema and save
path, order confirmation, the accounting modules and the ledger write path are
the seams. Do not test private helpers or component internals.

**Admin product seam.** Extend the existing admin tests: cost is required, null
and negative and fractional values are rejected, a valid cost saves and reloads,
and storefront queries still omit cost.

**Confirmation seam.** A variant without a cost refuses confirmation with a clear
message; a variant with a cost freezes it on every line.

**Correction seam.** Correcting a delivered line updates the line, posts exactly
one cost-of-goods entry at the delivery date, writes one audit row, and cannot be
applied twice. A non-admin cannot run it. A pre-go-live line updates without a
ledger entry.

**Actual-profit seam.** A new disposable PGlite test suite, modelled on the
existing accounting tests, seeds delivered orders with known costs, discounts,
delivery fees, courier costs, overhead categories, a returned order and a
pre-go-live delivery. It asserts order profit, line shares summing to the order,
overhead allocation adding up to the pool, monthly stability, unattributed
delivery and exclusion rules. The calculation is observed through its public
functions, not SQL shape.

**Expense-category seam.** The category save path accepts and persists the
overhead flag; the seeded delivery category is non-overhead; the overhead query
excludes it and includes reversals correctly.

**Existing distribution tests stay green.** Owner shares still use trading
profit. Add a test that actual profit does not appear in retained profit or the
distribution guard.

**Manual verification.** The product editor, correction queue, order courier
field, books actual-profit panel and expense-category flag are checked at 360 px
and desktop. The closing gate is lint, typecheck, the full test suite and a
production build.

## Out of Scope

- Stock lots, batches, serial numbers or mixed-cost units within one option.
- Automatic backfilling of historical cost or courier cost.
- Allocating overhead to unsold stock or individual inventory units.
- Allocating advertising per campaign, salaries per person or any other
  activity-based costing.
- Changing owner shares, retained profit or distributions to use actual profit.
- Showing courier cost or purchase cost on the storefront or in customer emails.
- A supplier purchase-order or inventory-receiving workflow.
- Reconstructing a historical per-holder allocation across past share changes.
- Multi-currency or floating-point money arithmetic.

## Further Notes

The two profit figures answer different questions and must stay separate:

- **Product gross margin** answers "did this watch sell above its purchase cost?"
- **Actual profit** answers "after the courier and a share of the shop's running
  costs, did this order or product make money?"
- **Ledger trading profit** answers "did the shop make money from cash that
  actually moved?" and remains the basis for owner distributions.

The local books currently contain delivered lines with no frozen cost. They stay
in the correction queue until an admin supplies the real cost. The feature
deliberately does not make that warning disappear by inventing history.
