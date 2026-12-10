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

**Status:** ready-for-agent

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
