# 04: Coherent demo books

**What to build:** A fresh demo seed whose delivered orders are already in the
books with real frozen costs, and whose holders have initial share history, so
the feature is coherent without pressing repair.

**Blocked by:** 01 (reconciliation), 03 (share history)

**Status:** ready-for-agent

- [ ] Seeded order lines snapshot the variant cost at seed time.
- [ ] After the fictional books are created, seeded delivered orders after
      go-live are reconciled once at their original event dates.
- [ ] Seeded holders get initial profit-share history at the fictional go-live
      date.
- [ ] A fresh seed shows delivered sales, COGS and holder shares consistently.
- [ ] Running the seed twice changes nothing and does not duplicate ledger rows
      or share entries.
- [ ] A store that already has real books is still left untouched.
- [ ] `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.

## Comments

Landed as `fix(accounting): seed coherent demo books`.
