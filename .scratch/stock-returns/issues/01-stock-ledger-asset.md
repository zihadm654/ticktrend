# 01: Track stock as a ledger asset

**What to build:** Opening stock and supplier purchases become ledger rows, so
the books can answer what the stock is worth without borrowing the catalog's
current cost.

**Blocked by:** None

**Status:** ready

- [ ] `opening_stock` is a non-cash, money-in ledger kind with a label.
- [ ] `startBooks` accepts opening stock and writes an `opening_stock` row at
      go-live.
- [ ] A `postStockPurchase` helper writes one `inventory_purchase` row and
      refuses a date before go-live.
- [ ] `getLedgerStockValue()` returns `opening_stock + purchases − cogs +
      cogs_return`.
- [ ] The books page shows ledger stock, catalog stock and the difference, and
      has a stock purchase form.
- [ ] Tests cover the stock maths and that a purchase is not profit.
