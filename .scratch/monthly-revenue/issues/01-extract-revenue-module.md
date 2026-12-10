# 01: Extract the revenue module and lock in weekly parity

**What to build:** The dashboard's existing 14-day revenue calculation moves out of the admin page into one server module that owns range parsing, the confirmed-or-later filter, the SQL aggregation, Dhaka day bucketing, zero-filling, splitting current from previous, and the period totals. The Revenue panel keeps rendering exactly the weekly view it renders today. This is the prefactor that makes the monthly addition safe: the weekly view stays green and covered before it changes.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] A `monthly` value selects the monthly range; any other value, including missing or malformed input, selects weekly.
- [x] The weekly series returns 28 day buckets so the last 14 can be compared with the previous 14, and the dashboard displays only the current 14.
- [x] Only confirmed, packed, shipped and delivered orders contribute revenue; pending, cancelled and returned orders do not.
- [x] Days with no revenue are present as zero buckets, and an empty database produces an all-zero series with no comparison delta.
- [x] Today is included in the current weekly half, and the weekly chart's appearance, labels, tooltips and comparison are unchanged.
- [x] Automated tests exercise the weekly series and parser at the new module seam against a disposable database.
- [x] `pnpm lint`, `pnpm typecheck` and `pnpm test` pass, and no schema, migration, seed or dependency change is introduced.

## Comments

Implemented in `src/lib/admin/revenue.ts` with `tests/revenue.test.ts`, and the dashboard now consumes it. Weekly output (14 displayed days, confirmed-or-later revenue, all-order counts, zero-fill, `niceCeil` axis, duplicate tooltip/comparison copy) was preserved; the component moved to `src/components/admin/revenue-chart.tsx` in ticket 02. No schema, migration, seed or dependency change.
