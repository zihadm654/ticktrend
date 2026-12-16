# Spec: Stock as a ledger asset and returns by line

## Problem Statement

Two gaps make the books and the actual-profit report disagree with the shop.

**Stock.** Paying a supplier is cash out, but no screen can record it. The
ledger only knows about COGS at delivery, so "what is my stock worth per the
books?" has no answer. The books show the catalog's cost × quantity, which
drifts as soon as an option cost is edited and ignores what was actually paid
for the stock. ADR-0002 already decided that purchases are inventory, not an
expense, but the `inventory_purchase` and opening-stock paths were never wired
up.

**Returns.** A return is recorded as a whole-order status change. Every unit is
restocked, the whole sale is reversed and the whole cost is reversed. A customer
who keeps one of two watches, or a parcel that comes back with one damaged
watch, cannot be recorded: the shop either reverses too much revenue or puts a
damaged watch back on the shelf. Returned orders are also excluded from the
actual-profit report, so the courier bill and any written-off cost vanish.

## Solution

### Stock is a ledger asset

- Add `opening_stock` as a non-cash ledger kind. Opening stock is part of the
  position the books begin from, next to the opening cash balances.
- Make `inventory_purchase` reachable from the admin: date, wallet, amount and
  note. It moves cash out and stock value up, and it stays outside trading
  profit exactly as ADR-0002 says.
- Derive ledger stock value as
  `opening_stock + inventory_purchase − cogs + cogs_return`. Show it beside the
  catalog's cost × quantity and the difference between them, never mixed into
  one figure.
- Keep the opening position readable: the books page lists opening stock next
  to opening balances and opening capital.

### Returns are line-level events

- Add an `order_returns` header (date, reason, actor) and `order_return_items`
  (line, quantity, restocked quantity). A line can be returned over more than
  one event, but never beyond the quantity ordered.
- Recording a return:
  - restocks only the units marked restocked; damaged units stay out of stock
    and their cost stays in COGS as a real loss;
  - posts `sale_return` for the returned product sales (plus the delivery fee
    when the whole order comes back, so a failed delivery still nets to zero);
  - posts `cogs_return` for the restocked units only;
  - writes a timeline event naming the units, restocked units and reason.
- A partial return keeps the order delivered. When the last unit is returned the
  order moves to `returned` through the normal transition path, and the
  transition records the remaining units rather than double-posting.

### Actual profit nets returns

- The report includes returned and partially returned orders by delivery month.
- Units sold are `ordered − returned`. Product sales and discount use the sold
  units. Product cost is the cost of units the shop no longer owns: sold units
  plus damaged returned units; restocked units give their cost back.
- Courier cost belongs to the parcel, so the order keeps it. Overhead is
  allocated across units sold, so a fully returned order carries no overhead.
- A fully returned order appears as a "Returns & write-offs" row carrying the
  courier cost and any damaged cost, so the totals stay honest and add up.

## Acceptance Criteria

- [x] `opening_stock` is a non-cash, money-in ledger kind with a label and a
      direction rule.
- [x] Starting the books accepts opening stock and writes an `opening_stock`
      row at the go-live date.
- [x] An admin can record a stock purchase from the books page; it debits the
      chosen wallet and raises ledger stock value, but not trading profit.
- [x] The books page shows ledger stock value, catalog stock value and the
      difference.
- [x] An admin can record a return for any delivered/shipped order, one line at
      a time, with a restocked quantity and a reason.
- [x] Returned units cannot exceed the ordered quantity across all returns.
- [x] Restocked units return to stock; damaged units do not.
- [x] `sale_return` and `cogs_return` are posted per return event, not per order.
- [x] A full return still nets the sale and cost to zero and sets the order to
      `returned` once.
- [x] Actual profit uses net units, keeps damaged cost, keeps courier cost and
      ignores overhead for fully returned orders.
- [x] The report includes returned orders and reconciles to the ledger.
- [x] `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` pass.
