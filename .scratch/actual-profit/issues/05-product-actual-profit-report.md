# 05: Report actual profit by product and period

**What to build:** The books show an order-derived actual-profit report grouped
by product and option: units, product sales, product cost, delivery net, overhead
and actual profit, plus an actual unit cost. The report shows the monthly
overhead pool, unallocated overhead, unattributed delivery cost and a note
explaining why actual profit differs from ledger trading profit. Owner shares
stay on trading profit.

**Blocked by:** 04

**Status:** ready-for-agent

- [ ] A period report groups delivered lines by product and option.
- [ ] The report shows units, product sales, product cost, delivery net, overhead and actual profit.
- [ ] The report shows actual unit cost and actual profit per unit.
- [ ] Discount and delivery/courier allocation follow the order calculation exactly.
- [ ] Overhead is allocated within each delivery month and the monthly pools are shown.
- [ ] A month with overhead but no delivered units reports the pool as unallocated.
- [ ] Unattributed delivery cost is shown as delivery expenses minus attributed courier costs.
- [ ] The panel is labelled order-derived and sits beside ledger trading profit with a short reconciliation note.
- [ ] Returned orders and pre-go-live deliveries are excluded.
- [ ] Owner shares and the distribution guard still use trading profit.
- [ ] The report is usable at 360 px and desktop.
- [ ] `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.
