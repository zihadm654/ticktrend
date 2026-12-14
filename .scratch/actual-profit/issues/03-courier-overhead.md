# 03: Record courier cost and classify overhead expenses

**What to build:** An order carries the actual courier cost paid, separate from
the delivery fee charged to the customer. Expense categories say whether they
count towards overhead allocation, and a fresh store seeds a non-overhead
Courier category. The invoice total still comes from the ledger; the courier
field is an attribution figure.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Orders carry a non-negative courier cost in minor units, defaulting to zero.
- [ ] An admin can edit the courier cost on the order detail, including after delivery.
- [ ] Courier cost is never shown to customers.
- [ ] Expense categories persist an overhead flag, defaulting to on.
- [ ] The expense category editor exposes the flag.
- [ ] The seed marks Courier as non-overhead and leaves rent, utilities and similar costs as overhead.
- [ ] The ledger still records courier bills once; the order field does not post a second expense.
- [ ] `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.
