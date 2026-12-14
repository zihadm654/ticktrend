# 02: Show gross margin per line and order

**What to build:** An order shows product revenue, frozen cost, gross margin and
an unknown-cost marker. Per-unit margin is selling price minus frozen cost; an
order's margin is the sum of its line margins. A pending order says cost freezes
at confirmation, and a returned order nets to zero.

**Blocked by:** None (can start immediately)

**Status:** done

- [ ] A shared margin calculation returns per-line and order gross margin from frozen line costs.
- [ ] Known lines use the frozen cost, never today's option cost.
- [ ] Unknown-cost lines are marked unknown and counted, never treated as zero margin.
- [ ] Mixed orders report the known margin and the unknown units separately.
- [ ] A returned order reports zero margin.
- [ ] A pending order shows that cost freezes at confirmation rather than a margin.
- [ ] The order detail page shows the figures at 360 px and desktop.
- [ ] `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.

## Comments

Landed as `feat(orders): show gross margin from frozen costs`.

- A shared margin calculation returns unit margin, line margin and order gross
  margin from the frozen cost on each line. Known revenue and unknown units are
  reported separately, so a missing cost never becomes zero margin.
- A returned order reports zero; a pending order says cost freezes at
  confirmation; a cancelled order says margin is not recognised.
- Order detail shows product revenue, known cost, gross margin and an unknown
  cost warning, with per-line unit cost and margin for recognised orders.
