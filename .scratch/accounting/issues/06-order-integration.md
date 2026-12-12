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

**Status:** done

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

## Comments

Landed as `feat(accounting): order integration for costs, collections and returns`.

- `transitionOrderInTransaction` is the only trigger. With accounting on it
  freezes costs on confirmation and posts the delivery/return rows inside the
  same transaction; with the flag off or demo mode on it skips the imports
  entirely, so every transition behaves exactly as before.
- Confirmation copies each variant's current cost onto its order line. A line
  whose variant has no cost stays null, so margin is unknown rather than zero.
- Delivery posts a cash-affecting `sale_collection` for the order total into the
  wallet for the payment method (`cod` → cash, `bkash` → bKash, `nagad` → Nagad)
  and a non-cash `cogs` row for the frozen cost of the known lines. Fully
  unknown orders post no COGS row at all; partially unknown orders cost only the
  known lines.
- `delivered` can now go to `returned`, matching the accounting spec's "the sale
  happened, then it was undone". The return posts `sale_return` and
  `cogs_return` against the original amounts, while the existing stock
  restoration still runs once. A return from `shipped` has no sale in the books
  and posts nothing.
- The seed passes `accounting: false` through `TransitionDetails`, so historical
  demo orders never write live books; ticket 08 can seed the books explicitly.
- `tests/accounting-orders.test.ts` covers frozen costs surviving later variant
  edits, one collection plus one COGS per delivery, payment-method wallets, a
  return netting both sides and restoring stock once, cancel-before-delivery
  posting nothing, unknown and partial cost, the flag-off no-op, and the ledger
  totals. Order tests now assert the delivered → returned path.
