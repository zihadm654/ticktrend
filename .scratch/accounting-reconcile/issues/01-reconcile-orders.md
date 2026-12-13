# 01: Reconcile delivered orders missing from the books

**What to build:** An explicit, admin-guarded repair that finds delivered orders
with no live ledger rows and posts the missing sale, cost and return entries at
their original event dates, with a persistent warning and one-button repair on
the books page.

**Blocked by:** None (can start immediately)

**Status:** done

- [ ] The books module can summarise how many delivered orders after go-live are
      missing ledger rows, including their sale value.
- [ ] Reconciling posts a sale collection at the delivery event date and a cost
      row at the same date when a frozen cost exists.
- [ ] A delivered-then-returned order is reconciled as a sale plus a cost plus a
      matching return, so it nets to zero.
- [ ] An order returned before delivery and a delivery before go-live are left
      untouched.
- [ ] A partially posted order gains only its missing rows; existing rows are
      never duplicated.
- [ ] A second reconcile writes nothing and reports no remaining orders.
- [ ] A line with no frozen cost posts no cost row and remains warned as unknown.
- [ ] A missing wallet aborts the whole repair with a message naming the wallet
      kind and writes no rows.
- [ ] The action requires an admin session, respects the accounting flag and
      go-live, and revalidates the affected admin pages.
- [ ] The books page shows a persistent warning with the count and value of
      unposted deliveries and a working repair button with pending state.
- [ ] `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.

## Comments

Landed as `feat(accounting): reconcile delivered orders into the books`.

- The accounting orders module finds orders with a delivered event after
  go-live, compares live sale/cost/return rows, and posts only what is missing.
  Rows keep the original event dates; returned-after-delivery orders post both
  sides and net to zero.
- Delivery posting now checks the collection and cost rows independently, so a
  partially posted order can be completed without duplication.
- `reconcileOrderBooks` is admin-guarded and explicit. The books page warns with
  the count and value and offers a confirmation dialog that navigates to the
  since-go-live view after repair.
- `tests/accounting-reconcile.test.ts` covers posting, dates, idempotency,
  returns, returned-from-shipped, pre-go-live, partial repair, unknown cost and
  a missing wallet aborting the transaction.
