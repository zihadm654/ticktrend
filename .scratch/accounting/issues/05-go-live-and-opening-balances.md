# 05: Go-live and opening balances

**What to build:** The moment the books begin, and the starting position that goes
with it.

- A setup screen shown while no go-live date exists. It asks for the date and the
  opening position: a balance per money account and an opening capital figure per
  holder.
- Saving writes one `opening_balance` entry per account and one
  `capital_contribution`-style opening entry per holder, all dated on go-live, in
  one transaction. Saving twice is refused rather than duplicated.
- Once set, the go-live date is shown permanently in the section header, and no
  entry may be dated before it.
- Orders created before go-live remain visible on the dashboard and are excluded
  from accounting figures; the section does not claim to know their cost.
- Moving a go-live date after entries exist is refused with a message explaining
  that history would be invalidated.

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] Without a go-live date, the section shows setup instead of figures, and does
      not read as zero profit.
- [ ] Saving creates the expected entries, all dated go-live, and a second save is
      refused.
- [ ] Any entry dated before go-live is rejected with a clear message.
- [ ] Pre-go-live orders do not appear in collections, earned or trading profit.
- [ ] Orders with no frozen cost are reported as unknown margin, never as zero
      margin.
- [ ] The setup and header work at 360 px.
- [ ] Every action is admin-guarded and validated server side.
- [ ] `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.
