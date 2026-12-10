# 08: Seed, navigation, documentation and final verification

**What to build:** The parts that make the section feel finished and keep the next
agent honest.

- Seed a small fictional set of books: money accounts from the configured payment
  methods plus a bank account, a handful of expense categories, two holders, a
  go-live date, opening balances, a few expenses and one distribution. Idempotent,
  like the rest of the seed: running it twice changes nothing.
- Navigation: a "Money" group with the books entry, gated by the feature flag and
  absent in demo mode. The dashboard keeps its existing revenue panel and gains
  only a link.
- Documentation: an accounting task family in the spec document covering the
  books, expenses, holders and statements; glossary additions for any term the
  section introduced that the glossary missed; an invariant recording that ledger
  entries are immutable and corrected only by reversal.
- Final verification: the whole suite, a seed run twice, both pages at 360 px and
  desktop, and the print stylesheet.

**Blocked by:** 07

**Status:** ready-for-agent

- [ ] `pnpm db:seed` twice in a row leaves the accounting tables unchanged on the
      second run.
- [ ] The nav entry appears only with the flag on and never in demo mode, and the
      route is absent in both cases rather than merely hidden.
- [ ] The spec document describes the feature with acceptance criteria in the
      same shape as the existing task families.
- [ ] The immutability invariant is recorded where the other invariants live, so
      a future contributor cannot add an edit path by accident.
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` all pass.
- [ ] Both pages were checked at 360 px and desktop, and the statement prints on
      one page.
