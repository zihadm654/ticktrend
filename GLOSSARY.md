# TickTrendFit

A config-driven watch store: a storefront where customers order by phone, and an
admin panel where a small team confirms and fulfils those orders. The language
below is the one the code, the spec and the admin UI are expected to use.

## Language

### Selling

**Order**:
A customer's request to buy one or more watches, identified by a phone number
and moved through the fulfilment statuses.
_Avoid_: Purchase, transaction, sale

**Collection**:
Money actually received from a customer for an order. An order is not a
collection until the money lands.
_Avoid_: Payment, receipt

**Earned**:
The value of orders that have reached confirmed status or later, whether or not
the money has arrived yet.
_Avoid_: Revenue, sales, turnover, income

**Trading profit**:
Collections for a period, minus the cost of the watches delivered in it, minus
the expenses paid in it.
_Avoid_: Profit, net, earnings, take

**Cost of goods (COGS)**:
What the delivered watches originally cost the business, taken from the cost
frozen onto each order line at confirmation.
_Avoid_: Purchase cost, buy price, COGS as a shorthand for any stock spend

**Frozen cost**:
The unit cost copied onto an order line at the moment the order is confirmed, so
later price changes never rewrite an earlier sale's margin.
_Avoid_: Current cost, latest cost

**Return**:
A dated event recording units that came back from a delivered or shipped order,
line by line. Each line carries how many units returned and how many were fit to
go back on the shelf.
_Avoid_: Refund, reversal, RTO (as a status only)

**Actual profit**:
An order-derived figure separate from trading profit: what the customer kept
paying, minus the cost of units the shop no longer owns, the order's courier bill
and its share of overhead. Restocked units give their cost back; damaged units
keep it.
_Avoid_: Net profit, true profit, real profit

### Money

**Books**:
The shop's private accounting section: the ledger of money movements and the
reports summed from it. Not the storefront catalog and not a tax return.
_Avoid_: Accounts, finance, bookkeeping

**Ledger entry**:
One immutable record of money moving, or of a cost being recognised, at a point
in time. The books are nothing but a list of these.
_Avoid_: Transaction, journal line, record, posting (as a noun)

**Money account**:
A place money physically sits: cash, bKash, Nagad or a bank account.
_Avoid_: Wallet, pot, account (unqualified)

**Void**:
To mark a ledger entry as wrong without deleting it, by pairing it with a
reversal.
_Avoid_: Delete, remove, edit

**Reversal**:
The opposite ledger entry that cancels a voided one. Both stay in the history.
_Avoid_: Refund, credit note, correction entry

**Expense**:
Money paid out to run the shop, which reduces trading profit.
_Avoid_: Cost, spend, outflow

**Inventory purchase**:
Money paid to a supplier for watches bought for resale. It moves cash and
increases stock, but it is not an expense.
_Avoid_: Stock expense, purchase cost, restock

**Stock at cost**:
The cost value of units still in stock, reported separately from both cash and
trading profit because unsold stock is money that has left a wallet without yet
becoming a cost of goods. The books derive it as
`opening_stock + inventory_purchase − cogs + cogs_return` and show the catalog's
current cost × quantity beside it.
_Avoid_: Inventory value, stock value, asset

**Opening stock**:
The cost value of stock already on hand on the day the books begin. It is a
non-cash ledger row, like opening capital, because no money moved on that day.
_Avoid_: Initial inventory, starting stock value

**Adjustment**:
A ledger entry that corrects the books for something the system cannot derive,
allowed in either direction.
_Avoid_: Manual entry, journal

### Ownership

**Holder**:
A person with a stake in the business. The shop may have one or several.
_Avoid_: Owner, partner, shareholder, investor

**Ownership share**:
A holder's fixed percentage of the business, expressed in basis points. The
active holders' shares sum to 100%.
_Avoid_: Equity, stake, share (unqualified)

**Profit share**:
A holder's percentage of distributed profit, which may differ from their
ownership share.
_Avoid_: Cut, split, dividend rate

**Contribution**:
Money a holder puts into the business.
_Avoid_: Investment, capital injection, top-up

**Drawing**:
Money a holder takes out as their own capital, not as profit.
_Avoid_: Salary, withdrawal, distribution

**Distribution**:
A share of profit paid out to holders.
_Avoid_: Dividend, profit payment, bonus

**Retained profit**:
Cumulative trading profit minus everything already distributed. It belongs to
the holders but has not been paid out.
_Avoid_: Reserves, equity, balance

**Opening balance**:
The recorded starting cash in a money account on the day the books begin.
_Avoid_: Initial value, starting amount

**Opening capital**:
The holders' claim on the position the books start from. It is recorded without
moving cash, unlike a later contribution.
_Avoid_: Opening equity, initial investment

**Go-live date**:
The first day the books exist. Nothing earlier is reported by the accounting
section, and no ledger entry may predate it.
_Avoid_: Start date, cutover

**Statement**:
A printable page for one holder showing their ownership and profit share,
capital movements and computed share of retained profit over a date range. It is
not a payment and needs no login.
_Avoid_: Invoice, receipt, payout slip
