# 03: Effective-dated profit shares

**What to build:** A profit-share history so an old holder statement keeps the
share that was in force when it was printed, while current positions and new
distributions use today's share.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Profit-share entries store a holder, basis points and the date they take
      effect, with one entry per holder and date.
- [ ] The table is public-only and enforces 0–10000 basis points.
- [ ] A migration backfills an initial entry for every existing holder from
      go-live, or the holder's creation date when the books have not started.
- [ ] A statement resolves the share in force at its period end and uses it for
      the retained-profit split.
- [ ] The statement names the share and the date it was in force and hints when
      today's share differs.
- [ ] Changing a holder's profit share records a change effective today; past
      statements keep their old share.
- [ ] A new holder's share starts today, or at a future go-live date.
- [ ] A holder with no history rows falls back to the current share, so legacy
      and fixture data keep working.
- [ ] Starting the books records an initial entry for every holder; moving an
      empty books' go-live date moves those initial entries.
- [ ] The holder editor explains that share changes take effect today.
- [ ] `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.

## Comments

Landed as `feat(accounting): effective-dated profit shares`.
