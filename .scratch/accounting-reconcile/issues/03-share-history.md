# 03: Effective-dated profit shares

**What to build:** A profit-share history so an old holder statement keeps the
share that was in force when it was printed, while current positions and new
distributions use today's share.

**Blocked by:** None (can start immediately)

**Status:** done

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

- `holder_profit_shares` stores one basis-point share per holder and effective
  date, is public-only, and the migration backfills every existing holder from
  go-live (or their creation date before the books start).
- `getShareAsOf` resolves the share at the statement's end date. A holder with
  no history falls back to the current row; a history that starts later gives
  zero, so a new holder does not earn profit from before they joined.
- Statements now show the share in force on the period end, its effective date,
  and a note when today's share differs.
- Saving a changed share records an entry effective today, or a future go-live
  date; a new holder gets the same treatment. Same-day saves update one row.
- Starting the books seeds an initial share for every holder; moving an empty
  books' go-live date moves those initial entries.
- The holder editor explains that share changes take effect today.
