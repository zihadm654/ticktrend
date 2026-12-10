# 02: Add the monthly revenue view and toggle

**What to build:** The Revenue panel gains a compact Weekly / Monthly switch. Weekly remains the trailing 14-day view. Monthly shows the trailing 12 calendar months in Asia/Dhaka as monthly bars, includes the current partial month marked "so far", and compares the period with the previous 12 months. The selected view is server-rendered from `?range=monthly` (weekly when absent), and the hero number, delta, axis, tooltips, captions and screen-reader table all follow it. The layout works at 360 px and desktop, and the dashboard task in the specification documents both views.

**Blocked by:** 01

**Status:** done

- [x] The Revenue panel header has a Weekly / Monthly control with the selected view marked accessibly; the dashboard defaults to weekly.
- [x] The monthly view returns 24 month buckets so the last 12 can be compared with the previous 12, and the current month is the newest bucket.
- [x] Month buckets use Asia/Dhaka calendar boundaries: an order late on the last UTC day of a month lands in the next Dhaka month, and months with no revenue appear as zero bars.
- [x] The current partial month is included in the bars, hero total and delta, and is labelled "so far" in the tooltip and screen-reader table.
- [x] The hero shows the sum of the shown months, the delta compares with the previous 12 months, and the axis uses clean rounded money values.
- [x] Tooltips show month and year, revenue and order count; the screen-reader table lists every month with orders and revenue.
- [x] The "Orders today" hint follows the selected range ("last 14 days" / "last 12 months"); the "Revenue this week" KPI is unchanged.
- [x] At 360 px the chart does not overflow horizontally, every other month label is hidden, every bar remains keyboard-focusable with a tooltip, and the panel header stacks if needed.
- [x] An invalid or missing range parameter falls back to weekly, and the monthly view is bookmarkable via the URL.
- [x] Automated tests cover monthly bucketing, the Dhaka boundary, partial current month, zero-filled months and comparison totals.
- [x] The admin dashboard task in the specification documents the weekly and monthly revenue views.
- [x] `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` pass, and the weekly view is visually unchanged.

## Comments

Implemented across `src/lib/admin/revenue.ts`, `src/components/admin/revenue-chart.tsx`, `src/app/admin/(panel)/page.tsx`, `src/app/admin/admin.css` and `docs/SPEC.md`, with monthly cases in `tests/revenue.test.ts`.

- Toggle is URL-driven (`?range=monthly`, weekly default) using the existing `.admin-mini-tabs` pill, extended to accept links and `aria-current`.
- Monthly window starts at Dhaka midnight on the first day of the month 23 months before the database clock, so the oldest compared month's first day is included. Verified with a late-UTC/first-Dhaka-day test.
- Current month is marked "so far" in the tooltip and screen-reader table; the delta remains period-over-period as agreed.
- Manual/HTTP verification against the real configured Postgres: `/admin` and `/admin?range=monthly` both render 200; weekly shows 14 day labels and "last 14 days", monthly shows 12 month labels and "last 12 months"; current month renders `(so far)`.
- Fixed a driver-only bug found during that render: postgres-js rejects a bare `Date` parameter in a raw `sql` fragment (PGlite accepts it), so the module now passes ISO strings cast to `timestamptz`. All tests still pass.
- Visual check completed with headless Firefox at 360 px and 1280 px: no horizontal overflow (`scrollWidth === innerWidth`), weekly shows 14 bars / 14 labels on desktop and 7 labels on mobile, monthly shows 12 bars / 12 labels on desktop and 6 on mobile, the panel header stacks at 360 px, and the current month renders "(so far)".
