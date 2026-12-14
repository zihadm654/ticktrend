# 03: Product margin report

**What to build:** The books show a period report of gross margin by product and
option, clearly labelled as order-derived rather than ledger-derived. It lists
units, sales, known cost, known margin and unknown units, excludes pre-go-live
deliveries and returned orders, and links the missing-cost warning to the product
list.

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] A period query groups delivered order lines by product and option.
- [ ] Known sales, cost and margin are summed from frozen line costs.
- [ ] Unknown-cost units and sales are counted separately and never valued at zero.
- [ ] Deliveries before go-live are excluded.
- [ ] Returned orders are excluded so a return does not create margin.
- [ ] The books panel is labelled as order-derived, not a ledger figure.
- [ ] The existing unknown-stock-cost warning links to the product list.
- [ ] The panel is usable at 360 px and desktop.
- [ ] `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.
