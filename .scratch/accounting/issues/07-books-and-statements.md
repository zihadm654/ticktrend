# 07: The books page and the holder statement

**What to build:** The section's front door, and the one page a partner ever sees.

The books page, for a chosen period (this month by default, any range on request):

- **Trading profit**, the headline, with the period's collections, cost of goods
  and expenses shown as the three things that produced it.
- **Earned versus collected**, with the difference labelled as orders confirmed
  but not yet delivered, so the two figures explain each other.
- **Cash by money account**, each balance visible without a click.
- **Stock at cost**, shown next to cash and reported separately from the ledger
  figure, so a shop that has just restocked reads correctly.
- **Retained profit** and, when there are several holders, each one's share.
- Recent entries, newest first, with their kind, account, amount and any void
  marker.
- A permanent marker of the go-live date.

The holder statement, one page per holder, printable:

- Ownership share and profit share, stated separately.
- Opening capital, contributions, drawings, distributions, and the closing
  capital figure.
- Their profit-share of retained profit as a clearly computed figure, not a
  payment.
- A heading and a date range, so a printed page can be identified later.
- Print styles that fit one page without the admin chrome.

Both pages are server-rendered, read only through the ledger module, and invisible
when the flag is off or demo mode is on.

**Blocked by:** 03, 04, 05, 06

**Status:** done

- [ ] Every figure on the books page reconciles with a direct sum of the ledger
      entries it claims to summarise.
- [ ] Changing the period changes every period figure and leaves wallet balances,
      retained profit and the go-live marker alone.
- [ ] Profit and cash are visually distinct, and retained profit is never
      presented as spendable cash.
- [ ] The statement prints on one page, without navigation, and keeps drawings
      and distributions separate.
- [ ] Unknown margin is visible wherever it exists rather than silently low.
- [ ] Both pages render at 360 px with no horizontal overflow, and figures are
      exposed as tables and headings for screen readers.
- [ ] A missing or malformed period falls back to this month rather than erroring.
- [ ] `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.

## Comments

Landed as `feat(accounting): books report and printable holder statement`.

- The books front door keeps the ticket-05 setup state, then switches to a
  period report. `parsePeriodParams` defaults a missing, malformed or backwards
  range to the current Dhaka month instead of throwing at the page boundary.
- Trading profit is the headline, with collected, cost of goods and expenses as
  the three figures that produce it. Earned vs collected sits beside a named gap:
  positive is "confirmed, not yet delivered"; negative is "collected for earlier
  orders".
- Cash is a per-wallet table with all-time balances and the period's movement;
  stock at cost is a separate panel because a restock correctly makes the two
  disagree. Changing the period leaves balances, retained profit, stock and the
  go-live marker untouched.
- Unknown margin is reported separately from COGS. `getUnknownCostCoverage`
  counts delivered orders with null frozen costs by delivery event, so a fully
  unknown order still warns even though it posts no COGS row. In-stock units
  without a cost price get the same warning in the stock panel.
- The holder statement is its own route outside the admin shell, so print has no
  navigation to hide. It states ownership and profit share separately, shows
  opening capital, contributions, drawings, distributions and closing capital,
  and labels the profit-share figure as computed. Its default range is go-live
  to today; a later range carries prior capital forward and stops retained
  profit at its end date. Print CSS drops panels to a compact one-page layout.
- `tests/accounting-books.test.ts` covers period fallback, statement range
  clamping, statement arithmetic and movement separation, retained profit at a
  statement end date, and unknown-cost coverage by delivery event.
- Verified with `pnpm lint`, `pnpm typecheck`, the full `pnpm test` run and
  `pnpm build`. The layout uses the existing card tables and responsive grids;
  the 360 px browser check landed in ticket 08's final pass.
- Ticket 08's print check found that the print viewport is narrower than the
  card-table breakpoint, so the statement inherited the mobile card layout, and
  the shell's `100vh` minimum height left a blank second page. Print CSS now
  restores the two-column detail rows and real table columns and clears that
  minimum height; the seeded statement prints on one A4 or Letter page.
