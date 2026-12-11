# 06: Order integration — frozen cost, collections and returns

**What to build:** Sales enter the books without anyone re-entering them, and
returns leave cleanly.

- On **confirmation**, copy each variant's current `cost_price` onto its order
  line. A line whose variant has no cost price keeps a null frozen cost.
- On **delivery**, post two entries in the same transaction as the status change:
  a `sale_collection` into the money account matching the order's payment method,
  and a non-cash `cogs` entry for the frozen cost total. If any line has an
  unknown cost, still post the collection, and record the cost of the known lines
  while the order is reported as partially unknown margin.
- On **return**, post the paired `sale_return` and `cogs_return` entries against
  the order so the sale nets to zero. A return is not a void: the sale happened
  and was then undone. The existing stock restoration is unchanged.
- The accounting reaction is invoked from the one place every status change
  already goes through, and accounting never writes order status.
- With the feature flag off or demo mode on, the reaction is an unconditional
  no-op: no accounting rows are read or written, and the transition succeeds
  exactly as before.

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] Confirming an order freezes its unit costs; editing the variant's price
      afterwards does not change those figures.
- [ ] Delivering posts exactly one collection and one cost entry, both tagged with
      the order, and a second delivery attempt cannot double-post because the
      transition itself is guarded.
- [ ] A cash-on-delivery order posts to cash; bKash and Nagad post to their own
      accounts.
- [ ] Returning an order nets its collection and its cost to zero, and the stock
      restoration still happens exactly once.
- [ ] A cancelled-before-delivery order posts nothing.
- [ ] A line with no cost price yields unknown-or-partial margin, never a
      fabricated zero.
- [ ] With demo mode on, a delivered order writes no accounting rows and the
      existing sandbox suite still passes.
- [ ] With the flag off, nothing changes anywhere.
- [ ] `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.
