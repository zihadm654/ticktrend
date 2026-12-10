# 04: Holders, capital and distributions

**What to build:** Who owns the business, what they have put in and taken out, and
what they are owed.

- Holders: create, edit, deactivate. Each carries an ownership share and a profit
  share in basis points, and an optional note.
- The active holders' ownership shares must total exactly 10000. Enforced on
  every write, inside a transaction, with a clear message naming the current
  total.
- Post a contribution, a drawing, or a distribution from a holder's page.
- A distribution takes one total, splits it by profit share using
  largest-remainder rounding so the parts sum exactly to the total, and lets the
  individual amounts be adjusted before saving. It writes one entry per holder
  sharing a group id.
- A holder page shows their entries and their position: opening contribution,
  contributions, drawings, distributions, and their profit-share of retained
  profit as a computed, clearly-labelled figure that is not a ledger entry.

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] Summing ownership across active holders to something other than 100% is
      refused, including when deactivating a holder would break the total.
- [ ] Profit share is independent of ownership share and is never inferred from it.
- [ ] Splitting a total across uneven profit shares always sums exactly to the
      total, including thirds, sevenths and a one-taka total.
- [ ] A distribution is one grouped event but each holder's row is visible and
      auditable on their own page.
- [ ] The holder position keeps drawings and distributions apart in both the data
      and the presentation.
- [ ] Retained-profit share changes when profit changes but creates no ledger
      entries.
- [ ] Every action is admin-guarded and every input is validated server side.
- [ ] The holder page works at 360 px.
- [ ] `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.
