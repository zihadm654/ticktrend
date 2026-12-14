# Spec: Cost, gross margin and owner profit allocation

## Problem Statement

The shop can sell watches and confirm orders, but the owner cannot enter what a
watch cost. The product editor asks for retail price, selling price and stock,
but not cost, so every option created through the admin has an unknown cost.
When an order is confirmed, the order line therefore freezes no cost. Cost of
goods stays at zero, trading profit is overstated, and the books can only warn
that stock and delivered watches have unknown cost.

The owner also cannot see what a single watch or a single order earned. The
books show collected money, cost of goods, expenses and one trading-profit
figure, but there is no gross margin per unit, per order or per product to explain
that figure.

Finally, the owner's share of profit is shown on the books and statements, but
the distribution form starts from a blank total and has no relationship to the
profit available. It is possible to distribute more than the shop has retained,
and the owner cannot see a single view of profit, distributions already paid and
each holder's remaining share.

## Solution

Let the owner enter an optional cost per product option. The cost is admin-only,
is never sent to the storefront, and is frozen onto each order line when the
order is confirmed. A blank cost remains unknown, never zero.

Show gross margin from the frozen line cost: selling price minus cost per unit,
the sum of line margins per order, and a period report by product and option.
This is an operational margin view derived from order lines; the ledger remains
the source of truth for cash, cost of goods, trading profit and retained profit.

Connect the existing retained-profit figure to the owners' profit shares. Show
lifetime trading profit, distributions already paid, retained profit and each
holder's share. Prefill a distribution from available retained profit only when
the owner explicitly asks, keep every part editable, and refuse to distribute
more than the retained profit as of the distribution date.

## User Stories

1. As a shop owner, I want to enter a cost per product option, so that the books know what a delivered watch cost.
2. As a shop owner, I want to leave a cost blank, so that a watch bought without a reliable cost is honestly unknown rather than valued at zero.
3. As a shop owner, I want to clear a cost back to unknown, so that a wrong figure can be removed without pretending the watch was free.
4. As a shop owner, I want to see selling price minus cost and the margin percentage while editing an option, so that I can price a watch before publishing it.
5. As a shop owner, I want cost to stay out of the storefront, so that customers never see my buying price.
6. As a shop owner, I want a confirmed order to freeze the option's current cost, so that a later cost edit cannot rewrite an earlier sale.
7. As a shop owner, I want an existing order to keep its frozen cost, so that its margin stays stable.
8. As a shop owner, I want an existing order with no frozen cost to stay unknown, so that history is not invented.
9. As a shop owner, I want stock at cost to update when I enter a cost, so that the books show the value of unsold stock.
10. As a shop owner, I want units with and without a cost counted separately, so that I know how much of my stock value is missing.
11. As a shop owner, I want to see the gross margin of one unit, so that I know whether an option is worth selling.
12. As a shop owner, I want to see the gross margin of an order, so that I know what that sale earned before shop expenses.
13. As a shop owner, I want an unknown-cost line marked unknown on the order, so that I never mistake a missing figure for a zero.
14. As a shop owner, I want a returned order's margin to net to zero, so that a returned watch does not look profitable.
15. As a shop owner, I want to see that cost freezes at confirmation when an order is still pending, so that I do not expect a margin before the sale is confirmed.
16. As a shop owner, I want a period report of gross margin by product and option, so that I can see which watches made money.
17. As a shop owner, I want the report to exclude deliveries before go-live, so that it agrees with the books' history boundary.
18. As a shop owner, I want the report to exclude or net returned lines, so that it does not count a returned watch as a sale.
19. As a shop owner, I want the report to count unknown-cost units separately, so that its known total is not flattered by missing data.
20. As a shop owner, I want a link from the unknown-cost warning to the product list, so that I know where to enter the missing costs.
21. As a shop owner, I want the margin report clearly labelled as order-derived, so that I do not confuse it with the ledger's cost of goods.
22. As a shop owner, I want trading profit to keep its existing meaning, so that adding a margin view does not change the books.
23. As a shop owner, I want to see lifetime trading profit, distributions already paid and retained profit together, so that I understand the profit that remains.
24. As a shop owner, I want each active holder's profit share and computed amount, so that I know how the retained profit is divided.
25. As a shop owner, I want the current allocation labelled as using today's share, so that I do not confuse it with a historical statement.
26. As a shop owner, I want a statement to keep the share effective at its period end, so that a later share change does not rewrite a past statement.
27. As a shop owner, I want to see how much profit is available to distribute, so that I do not guess a total.
28. As a shop owner, I want an explicit action that fills a distribution from available retained profit, so that paying out is deliberate rather than automatic.
29. As a shop owner, I want to edit every holder's part before saving, so that an agreed split can differ from the default.
30. As a shop owner, I want the server to refuse a distribution larger than retained profit, so that the books cannot pay out profit that does not exist.
31. As a shop owner, I want that check to use the distribution date, so that a backdated payment is judged against the profit available then.
32. As a shop owner, I want a refused distribution to write no rows, so that a failed payment cannot leave a partial ledger.
33. As a shop owner, I want the profit allocation and distribution controls to work on my phone at 360 px, so that I can use them from the shop.
34. As a screen-reader user, I want the cost, margin and distribution controls to have clear labels and errors, so that the feature is usable without sight.
35. As a partner, I want the ledger to remain the authority for cash and profit, so that a margin report cannot silently change the books.
36. As a developer, I want unknown costs to remain unknown in every new report, so that the codebase keeps one honest rule for missing data.

## Implementation Decisions

**Cost lives on the product option.** The existing nullable `cost_price` column
on a product variant is exposed to the admin. A cost is a non-negative integer in
currency minor units or null. All units of one option share that cost; mixed-cost
batches are a separate stock-lot concern. No migration is needed.

**The product editor owns the input.** The Options tab gains a cost field beside
the selling price, with a live gross-margin amount and percentage. An empty field
saves null, and a clear action can remove a previously entered cost. A cost above
the selling price is allowed but shows a negative-margin warning; a loss leader
is a business decision, not a validation error. Cost is only read by admin and
accounting queries and never selected by storefront catalog queries.

**The server validates cost, not only the form.** The admin product schema
accepts only null or a non-negative integer and the existing save path persists
it. A negative or fractional cost is rejected before the product transaction.

**Cost freezing stays unchanged.** Confirmation already copies the variant cost
onto every order line. Adding the input does not change that path and does not
rewrite historical lines. Existing null frozen costs remain null forever unless
a separate, explicit historical-correction feature is built.

**Gross margin is an order-derived operational report.** A new accounting
margin module owns the arithmetic and queries:

- unit gross margin: line total minus frozen unit cost times quantity;
- order gross margin: the sum of its line margins;
- product gross margin for a period: delivered lines grouped by product and
  option.

Delivery fee and discount remain separate from product margin, so courier cost
is not silently treated as product profit. Unknown-cost lines are reported as
unknown and excluded from the known total; they are never valued at zero.
Returned lines are excluded or netted so a return does not create profit.
Deliveries before go-live are excluded from the period report.

**The margin module is not the ledger.** The books continue to derive collected
money, cost of goods, expenses and trading profit only from immutable ledger
rows. The product-margin panel is clearly labelled as order-derived and appears
beside, not inside, the ledger figures. Order detail may show margin for any
order, including one not yet delivered, because it is an operational view rather
than a books figure.

**Order detail shows the chain.** A confirmed order shows product revenue,
frozen cost, gross margin and an unknown-cost badge. A pending order says that
cost freezes at confirmation. A delivered order shows the actual margin; a
returned order nets to zero.

**Owner allocation uses retained profit.** The books owner panel shows lifetime
trading profit, lifetime distributions, retained profit and each active holder's
current profit share and computed amount. The current split is labelled as using
today's share; printable statements keep the share effective at their period end,
which is already the statement behaviour.

**Available profit is explicit.** The distribution form shows the retained profit
available at the chosen date. A button fills the total from that figure and
splits it by current profit share. The form does not silently prefill on load,
because profit is not cash and paying it must be deliberate. Every part remains
editable, and the parts must still add up to the total.

**The server guards over-distribution inside the transaction.** The distribution
function reads retained profit as of the distribution date and refuses a total
larger than that amount. The read and the inserts share one transaction, so a
concurrent change cannot make the check stale. A failed guard writes no rows. A
negative or zero available profit cannot be distributed. The error message names
the available amount so the owner can correct the total.

**Current shares drive current allocations.** The allocation panel and the
prefill use the holder's current profit share. The effective-dated share history
continues to govern statements; this spec does not attempt to reconstruct a
historical allocation of cumulative retained profit across past share changes.

**Existing history stays unknown.** The delivered orders already in the local
books have null frozen costs. They remain unknown and keep the existing warning.
Entering a variant cost now only affects orders confirmed after the change.

## Testing Decisions

**Test external behaviour at the highest existing seams.** Avoid testing private
helpers or component internals. The important seams are:

- the admin product schema and the product save function, for accepting,
  persisting and clearing a nullable cost;
- the accounting margin module, for unit, order and product gross margin with
  known, unknown and returned lines;
- the ledger distribution function, for the retained-profit guard and the
  no-rows-on-failure rule;
- the existing holder and books queries, for the owner allocation figures.

**Admin product seam.** Extend the existing admin tests that already validate
product options and save/reload products. Assert that null, zero and positive
costs are accepted, that negative and fractional costs are rejected, that the
value survives a save and reload, and that an empty field clears it back to
unknown. The storefront catalog test must keep proving that cost is absent from
customer-facing product queries.

**Margin seam.** A new disposable PGlite test, modelled on the existing
accounting books and orders tests, seeds orders with known and unknown frozen
costs, multiple quantities, a returned order and a delivery before go-live. It
asserts unit and order margin arithmetic, unknown-cost counts, return netting and
period exclusion. The tests observe the public margin functions, not SQL shape.

**Distribution seam.** Extend the existing holder tests that post distributions
through the ledger. Assert that an exact-retained distribution succeeds, an
over-distribution is refused with no rows written, a backdated distribution is
judged against the earlier retained figure, and a zero-profit store cannot
distribute. Keep the existing part-sum, duplicate-holder and inactive-holder
tests.

**Existing seams are preferred.** No new test framework or route-level test is
needed. The admin schema, accounting module and ledger already have disposable
PGlite patterns. The new tests should use the same fixtures and migration setup.

**Manual verification.** The product editor, order detail, books margin panel,
owner allocation panel and distribution form must be checked at 360 px and
desktop. The existing lint, typecheck, full test suite and production build are
the closing gate.

## Out of Scope

- Stock lots, batches or serial numbers, and mixed-cost units within one option.
- Backfilling a cost onto an existing order line or rewriting a frozen cost.
- Allocating shop expenses, rent, ads or salaries to individual units.
- Automatically posting a distribution when profit changes.
- Showing cost or margin on the storefront or in customer-facing emails.
- Reconstructing a historical per-holder allocation across past share changes.
- Changing the meaning of trading profit, retained profit or the ledger.
- A new inventory-purchase workflow or supplier purchase orders.

## Further Notes

The local books currently contain delivered orders with null frozen costs. Their
cost of goods is zero and trading profit is higher than the truth; the existing
unknown-cost warning is the correct result. This spec deliberately does not make
that warning disappear by inventing a cost.

The split between product gross margin and shop trading profit is intentional:
product margin answers "did this watch earn more than it cost?", while trading
profit answers "did the shop earn money after running costs?". Neither replaces
the other.

The profit chain the UI should make visible is:

```text
selling price − frozen unit cost        = unit gross margin
sum of line margins                     = order / product gross margin
collections − cost of goods − expenses  = trading profit
trading profit − distributions          = retained profit
retained profit × profit share          = holder's share
```
