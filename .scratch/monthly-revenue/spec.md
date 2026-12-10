# Spec: Monthly revenue view on the admin dashboard

## Problem Statement

The admin dashboard's Revenue panel only answers "how did the last two weeks go?". A shop owner running the store from a phone has no view of month-over-month performance: seasonality, a slow month, a promotion that lifted a whole month, or whether this month is on track. The only longer-horizon number is the "Revenue this week" tile, which is a different timeframe entirely. Without a monthly view, the owner has to export data or keep a separate spreadsheet to spot trends.

## Solution

Add a **Weekly / Monthly** switch to the existing Revenue panel.

- **Weekly** stays exactly what it is today: the trailing 14 days as daily bars, compared with the previous 14 days.
- **Monthly** shows the trailing **12 calendar months** as monthly bars, compared with the previous 12 months. The current, partial month is included and labelled "so far" so it is not misread as a fall.
- Both views use the same revenue definition: orders at confirmed, packed, shipped or delivered; Asia/Dhaka calendar boundaries; integer minor units rendered by `formatMoney`.
- The view is selected by a URL parameter (`?range=monthly`, default weekly), so it is server-rendered, shareable and bookmarkable, and adds no client-side JavaScript.
- The Revenue hero number, percentage change, axis labels, tooltips and screen-reader table all follow the selected range. The rest of the dashboard, including the "Revenue this week" KPI, is unchanged.

## User Stories

1. As a shop owner, I want to switch the Revenue panel between weekly and monthly, so that I can choose the horizon that answers my question.
2. As a shop owner, I want the monthly view to show one bar per calendar month, so that I can see month-over-month performance at a glance.
3. As a shop owner, I want the monthly view to cover the last 12 months, so that I can see a full year of trend and seasonality.
4. As a shop owner, I want the current partial month included, so that I can see how this month is tracking.
5. As a shop owner, I want the current month labelled "so far", so that I do not mistake an incomplete month for a collapse in sales.
6. As a shop owner, I want the hero number to be the total revenue for the months shown, so that it matches the bars.
7. As a shop owner, I want a percentage change against the previous 12 months, so that I know whether the trend is up or down.
8. As a shop owner, I want only confirmed orders onward counted, so that the monthly and weekly numbers use the same definition and cancelled or returned orders do not inflate revenue.
9. As a shop owner, I want revenue bucketed by Asia/Dhaka months, so that an order placed late on the last evening of a month lands in the correct month.
10. As a shop owner, I want months with no revenue shown as zero-height bars, so that a quiet month is visible instead of leaving a gap.
11. As a shop owner, I want the monthly tooltip to show the month and year, revenue and order count, so that I can inspect a single month.
12. As a shop owner, I want the current month's tooltip to say "so far", so that the partial data is explicit.
13. As a shop owner, I want the axis to round up to clean money values, so that the gridlines are easy to read.
14. As a phone-based admin, I want the monthly chart to fit at 360 px without horizontal overflow, so that I can use it on the phone I run the shop from.
15. As a phone-based admin, I want the month labels thinned on small screens, so that they do not overlap.
16. As a keyboard user, I want to focus every bar and see its tooltip, so that I can inspect months without a mouse.
17. As a screen-reader user, I want a table of months with orders and revenue, so that the chart data is available non-visually.
18. As a screen-reader user, I want the partial month announced as "so far", so that the same caveat is available to me.
19. As an admin, I want the dashboard to open in the weekly view by default, so that nothing changes for people who do not use the new view.
20. As an admin, I want the selected range to live in the URL, so that I can bookmark or share the monthly view.
21. As an admin, I want an invalid or missing range parameter to fall back to weekly, so that a malformed link never breaks the dashboard.
22. As an admin, I want the toggle to show which view is selected without relying on colour alone, so that it remains legible.
23. As an admin, I want the "Orders today" hint to follow the selected range, so that its "in the last N" text is not stale while the monthly chart is shown.
24. As an admin, I want the weekly chart's data, labels, comparison and layout to remain visually unchanged, so that the new view does not regress the existing one.
25. As an admin, I want months that cross a year boundary labelled with the correct year in the tooltip and table, so that January is unambiguous.
26. As a template developer, I want the revenue aggregation and series construction in one module, so that the dashboard page stays thin and the behaviour is testable.
27. As a template developer, I want the new module covered by automated tests, so that timezone, month-window and partial-month behaviour cannot regress silently.
28. As a template developer, I want no schema change, migration or new dependency, so that the template stays easy to fork and deploy.
29. As a template developer, I want the monthly chart rendered on the server, so that the storefront/admin bundle stays free of client chart code.
30. As a template developer, I want the specification's admin dashboard task to document both revenue views, so that the contract matches the product.
31. As a template developer, I want the layout to stack the panel header on small screens, so that the new toggle does not squeeze the description at 360 px.

## Implementation Decisions

### Revenue module

- A new server-only revenue module owns everything between the database and the chart: range parsing, the confirmed-or-later filter, the SQL aggregation, Dhaka day/month bucketing, zero-filling, splitting current from previous periods, and the hero/delta figures.
- The module exposes a `RevenueRange` union (`weekly` | `monthly`), a range parser that returns weekly for any value other than `monthly`, and an async `getRevenueSeries(range, now)` function. `now` is passed in so month and day boundaries are deterministic in tests and consistent with the database clock the page already reads.
- The returned shape carries the unit (`day` | `month`), the full previous-plus-current bucket series, the current and previous halves, period order count, period revenue, previous revenue and the fractional change. Buckets carry a date, order count and revenue.
- Weekly keeps today's behaviour: 28 trailing days are queried so the previous 14 can be compared, and the final 14 are displayed. Weekly is not re-bucketed or re-aligned to Dhaka midnights; parity with the current chart is the goal.
- Monthly displays 12 calendar months and queries 24, so the prior 12 months are available for comparison. The window starts at the first day of the month 23 months before `now`, in Dhaka time. Grouping uses the Dhaka calendar month, not UTC.
- The current partial month is included in the monthly series and in the hero and delta. The UI marks it "so far"; the comparison is deliberately period-over-period, matching the weekly view, and can look pessimistic mid-month.
- The confirmed-or-later status set is defined once and shared by both ranges. Money remains integer minor units until formatting.

### Dashboard page

- The page reads the `range` search parameter and passes a validated range to the revenue module.
- The Revenue panel is rendered by a server component that receives the series and range. It renders the hero number, delta, bars, tooltips and screen-reader table, and handles the only two differences between ranges: day labels versus month labels, and the day/month tooltip format. No client component is added.
- The panel action slot holds a compact Weekly / Monthly pill. The two options are links to the dashboard with and without `?range=monthly`, marked with `aria-current` for the selected option and using `scroll={false}`.
- The existing compact two-option pill styles are extended to support links and `aria-current`; the existing Write/Preview control keeps working unchanged.
- The panel description, delta copy, chart caption and screen-reader table caption follow the selected range ("last 14 days" or "last 12 months").
- The "Orders today" hint follows the selected range, so it reads "N in the last 14 days" or "N in the last 12 months".
- The "Revenue this week" KPI and every other panel are untouched.
- On small screens the Revenue panel header may stack so the pill does not squeeze the description; the chart itself reuses the existing bar, grid and tooltip styles.
- On phones, every other month label is hidden using the existing odd-label rule; all bars remain focusable and their tooltips remain available. The screen-reader table always carries every month.

### Documentation

- The admin dashboard task in the specification notes that the Revenue panel has a weekly (trailing 14 days) and a monthly (trailing 12 calendar months, current month marked "so far") view, both confirmed-or-later only.

### Data and compatibility

- No schema change, migration, seed change or new dependency.
- The weekly view's data, labels, tooltips and comparison stay as they are.
- The range is read-only display state; it is not persisted and needs no rate limiting or write validation beyond falling back to weekly.

## Testing Decisions

A good test asserts observable revenue behaviour: which date bucket an order lands in, which statuses count, whether empty buckets are present, and what the current/previous totals and delta are. Tests must not assert SQL text, internal query shape, component internals or CSS class names.

The single seam is the new revenue module. It is tested against a disposable PGlite database in the same style as the existing catalog-query and orders suites: migrate a temporary database, insert a customer and orders with explicit creation timestamps, call `getRevenueSeries` with a fixed `now`, and assert the returned buckets and totals. The module is the highest point that does not require a browser or React test harness.

Modules under test:

- Range parsing: `monthly` is recognised; missing, empty, uppercase, repeated or arbitrary values fall back to weekly.
- Weekly series: 28 buckets, current 14 displayed, previous 14 compared, zero-filled, today included, confirmed-or-later only, cancelled/returned/pending excluded.
- Monthly series: 24 buckets, current 12 displayed, previous 12 compared, keys in chronological order, zero-filled, year rollover handled.
- Dhaka boundary: an order just before midnight UTC at a month boundary is counted in the next Dhaka month; a late-evening Dhaka order lands in the expected day.
- Current partial month: included in the current half and totals; the newest bucket is the current month.
- Comparison: period order count, period revenue, previous revenue and the fractional change are correct; an empty previous period yields no change.
- Empty database: all buckets zero and no delta.
- Regression: the full existing suite still passes, especially admin, orders and sandbox tests.

Prior art is the existing `node:test` suites that migrate a temporary database and exercise catalog queries, order transitions and admin validation. No new browser-testing framework is introduced. The chart, toggle, tooltips, keyboard focus and 360 px layout are verified manually at both phone and desktop widths.

## Out of Scope

- Changing the "Revenue this week" KPI, its link, or its timeframe.
- Redesigning the weekly chart or changing its data, labels or comparison.
- A custom date-range picker, fiscal months, a yearly view, quarter view, CSV/PDF export, or drill-down from a bar into filtered orders.
- A charting library or client-side chart interactions beyond the existing hover/focus tooltips.
- Any change to order status rules, money handling, revenue definition, tax, refunds or partial refunds.
- Schema changes, migrations, seed changes, demo-sandbox changes, or new environment variables.
- Localisation of month names beyond the existing `en-GB`/Dhaka formatting; multi-currency; timezone configuration per store.
- An ADR for the partial-month comparison; the trade-off is recorded here because it is local to the chart and easy to revisit.

## Further Notes

- The existing chart is already a trailing 14-day view even though people call it "weekly". The toggle keeps "Weekly" as the user-facing label and the description spells out "last 14 days", so the data does not change.
- The monthly delta includes the partial current month at the end and complete months in the prior period. This is the same period-over-period shape as the weekly chart; the "so far" label is the agreed mitigation. A future month-to-date comparison would be a separate change.
- The dashboard already gets its clock from the database (`now()` in the stats query), so the revenue series receives that same `now` rather than reading the Node clock independently.
- The implementation must stop the dev server before `pnpm build` because dev and build share `.next`; a leftover `.data/pglite/postmaster.pid` should be removed if dev was killed.
