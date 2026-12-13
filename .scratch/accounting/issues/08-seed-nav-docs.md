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

**Status:** done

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

## Comments

Landed as `feat(accounting): seed books, navigation and docs`.

- `seedBooks` runs only when accounting is on, demo mode is off, and there is no
  go-live setting, no ledger row, no holder and no previous marker. It reuses or
  creates the default wallets and categories, then seeds two fictional holders,
  go-live opening balances, a contribution, a drawing, four expenses and one
  distribution. The `${demoSeedKey}_accounting` marker keeps the second run a
  no-op; a snapshot of the tables was unchanged across two consecutive runs.
- The admin shell takes an `accounting` prop from `isAccountingEnabled()`, so the
  Money group (Books, Expenses, Holders) never renders in demo mode. Every
  accounting page also calls `notFound()` when the flag is off, so the route is
  absent rather than hidden. The dashboard only gained an "Open books" link.
- `docs/SPEC.md` now has the AC-01..AC-04 task family, the accounting data-model
  entries and the PF-04 seed note. `GLOSSARY.md` defines Books, Stock at cost,
  Opening capital and Statement. `AGENTS.md` and `CONTRIBUTING.md` record the
  module boundary and the immutable-ledger rule (invariant 15).
- `0003_safe_shiva.sql` originally used `opening_capital` inside the same
  transaction that added the enum value, which Postgres rejects. The constraints
  now avoid the literal: the cash whitelist omits it and the direction rule
  treats every non-outflow kind as inflow. `pnpm db:migrate` applies cleanly.
- Final pass: `pnpm lint`, `pnpm typecheck`, `pnpm test` (140 passed, 15
  `TEST_POSTGRES_URL` tests skipped locally) and `pnpm build` are green. Headless
  Firefox at 360 px and 1280 px reported no horizontal overflow on the books,
  holders and statement pages. A4 and Letter print output of the statement is one
  page with no print controls; the print stylesheet now restores the two-column
  detail rows and real table columns instead of inheriting the mobile card
  layout, and clears the shell's `100vh` minimum height so no blank page follows.
