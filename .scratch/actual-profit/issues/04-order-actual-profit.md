# 04: Show actual profit on an order

**What to build:** A delivered order shows product sales, delivery contribution,
product cost, its share of monthly overhead and actual profit. Each line shows
its frozen cost, courier share, overhead share and actual profit. A returned
order shows zero; a pending order says cost freezes at confirmation. A legacy
line with no cost points to the correction queue instead of showing a margin.

**Blocked by:** 01, 03

**Status:** ready-for-agent

- [ ] Actual profit is calculated from what the customer paid, frozen product cost, courier cost and overhead share.
- [ ] Discount is split across lines by value; delivery fee, courier and overhead are split by quantity.
- [ ] Line actual profits sum exactly to the order actual profit.
- [ ] Overhead is allocated within the order's delivery month and does not change when the report filter changes.
- [ ] A returned order reports zero actual profit.
- [ ] A pending or cancelled order shows no actual profit.
- [ ] A line with no frozen cost shows a correction prompt, not an unknown or zero margin.
- [ ] The order detail is usable at 360 px and desktop.
- [ ] `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.
