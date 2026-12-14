# 02: Show gross margin per line and order

**What to build:** An order shows product revenue, frozen cost, gross margin and
an unknown-cost marker. Per-unit margin is selling price minus frozen cost; an
order's margin is the sum of its line margins. A pending order says cost freezes
at confirmation, and a returned order nets to zero.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] A shared margin calculation returns per-line and order gross margin from frozen line costs.
- [ ] Known lines use the frozen cost, never today's option cost.
- [ ] Unknown-cost lines are marked unknown and counted, never treated as zero margin.
- [ ] Mixed orders report the known margin and the unknown units separately.
- [ ] A returned order reports zero margin.
- [ ] A pending order shows that cost freezes at confirmation rather than a margin.
- [ ] The order detail page shows the figures at 360 px and desktop.
- [ ] `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.
