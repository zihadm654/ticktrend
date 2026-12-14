# 01: Enter cost per product option

**What to build:** An owner can set, change or clear a unit cost for each product
option. The cost is admin-only, nullable and non-negative, and is frozen onto
order lines when the order is confirmed. The editor shows the unit gross margin
and percentage while typing.

**Blocked by:** None (can start immediately)

**Status:** done

- [ ] A product option accepts a nullable cost in whole currency minor units.
- [ ] Negative and fractional costs are rejected by the server, not only the form.
- [ ] The product editor has a cost field with the store currency and a live margin preview.
- [ ] Leaving the field empty saves an unknown cost, never zero.
- [ ] The cost survives a save and reload, and clearing it persists null.
- [ ] Storefront catalog queries still never select or expose cost.
- [ ] Confirming an order still freezes the option's current cost onto its line.
- [ ] `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.

## Comments

Landed as `feat(admin): enter cost per product option`.

- The admin variant schema now accepts a nullable, non-negative cost; the
  product editor exposes it beside selling price with a live margin amount and
  percentage, and an empty field saves unknown rather than zero.
- Existing persistence already spreads the validated variant fields, so the
  value saves and clears through the normal product transaction.
- Storefront catalog selection is unchanged; cost remains admin/accounting only.
- Admin tests cover null, zero, positive, negative and fractional costs, a saved
  reload, and clearing back to unknown.
