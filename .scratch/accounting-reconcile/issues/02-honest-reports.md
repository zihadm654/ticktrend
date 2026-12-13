# 02: Make report completeness honest

**What to build:** Correct the unknown-cost warning and give both books and
expenses a one-click whole-life view, so an owner sees older activity and
understands what the earned-vs-collected gap actually means.

**Blocked by:** None (can start immediately)

**Status:** done

- [ ] Unknown-cost coverage counts only orders currently delivered, delivered on
      or after go-live, and delivered inside the chosen period.
- [ ] Returned-after-delivery orders and pre-go-live deliveries no longer inflate
      the unknown-cost warning.
- [ ] The books page offers a "Since go-live" shortcut alongside "This month",
      using an explicit go-live-to-today range.
- [ ] The expenses page offers a "Since go-live" view alongside the month filter
      and displays the matching period label.
- [ ] The earned-vs-collected gap names both directions correctly: earned but not
      collected, and collected for earlier orders.
- [ ] The note explains that collection happens on delivery and that unposted
      deliveries may be part of the gap.
- [ ] The unknown-cost note says that a cost set now applies to future confirmed
      orders and never rewrites past lines.
- [ ] `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.

## Comments

Landed as `fix(accounting): honest report coverage and whole-life shortcuts`.

- Unknown-cost coverage now requires a delivery on or after go-live, inside the
  period, for an order that is still delivered. Returned-after-delivery and
  pre-go-live orders no longer inflate the warning.
- Books gains a "Since go-live" link beside "This month"; expenses accepts
  `range=since-go-live`, hides the month input in that mode and labels the whole
  books range.
- The earned-vs-collected copy now names both directions, says collection
  happens on delivery, and points at unposted deliveries. The unknown-cost copy
  says a cost set now applies to future confirmed orders only.
