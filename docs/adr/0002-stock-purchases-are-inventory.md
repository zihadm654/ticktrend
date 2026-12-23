# Stock purchases are inventory, not expense; cost is recognised at delivery

Paying a supplier for watches is cash out, but recording it as an expense would
count the same watch twice: once when bought and again as cost of goods when it
sells. We record it as an **inventory purchase** — it moves cash and increases
stock value, and it never touches trading profit — and recognise the cost as
**COGS at delivery**, from the cost frozen onto the order line when the order was
confirmed.

The alternative, expensing purchases at payment time, is simpler and is what most
small shops do. We rejected it because it makes profit meaningless in exactly the
situations where the owner most needs to trust it: a big restock month looks
catastrophic, and a month selling through old stock looks free.

A future contributor will look at `inventory_purchase` sitting outside the profit
sum and be tempted to "fix" it. This is the note that says: it is deliberate.

## Consequences

- Profit depends on stock having a cost. Variants without a cost price produce
  unknown margin, not zero margin, and must be reported as such. (Amended: every
  option cost is now required, and legacy delivered lines awaiting a cost appear
  in the explicit correction queue rather than being valued at zero. Returned
  and unsold legacy lines are filled from their option cost during the upgrade
  because they never contribute profit.)
- Stock value is tracked both as a balance (opening + purchases − COGS) and as
  the catalog's current cost × quantity. These can disagree when cost prices are
  edited after a purchase, or when an unsold product with stock is deleted;
  deletion writes no ledger rows, so the catalog figure drops while the ledger
  balance stays. The accounting section reports the ledger figure and the catalog
  figure separately rather than pretending they match.
- Opening stock is part of that balance and is written as a non-cash
  `opening_stock` row at go-live. A supplier payment is recorded from the books
  page as `inventory_purchase`: it debits the chosen wallet and raises stock
  value, never trading profit.
- Returns are line-level. A returned unit that goes back on the shelf reverses
  its COGS; a damaged unit does not, so its cost stays recognised as a real loss.
  Actual profit therefore counts sold units and keeps sold and damaged cost,
  while the ledger's COGS return covers only restocked units.
