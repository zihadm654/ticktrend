# 01: Require a purchase cost on every product option

**What to build:** An owner cannot save, publish or confirm a product option
without a real purchase cost. The "unknown cost" state disappears from the
product editor, stock-at-cost and order confirmation. Storefront queries still
never expose cost.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] The admin variant schema accepts only a non-negative integer cost, never null.
- [x] The product editor refuses to save an empty cost and shows the live margin once one is entered.
- [x] A cost above the selling price warns but still saves.
- [x] Confirming an order whose option has no cost fails with a clear message.
- [x] Confirmation still freezes the option's current cost on every line.
- [x] Stock at cost no longer reports unknown units.
- [x] Storefront catalog queries still omit cost.
- [x] `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.
