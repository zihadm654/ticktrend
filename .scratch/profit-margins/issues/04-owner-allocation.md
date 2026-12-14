# 04: Owner allocation and guarded distribution

**What to build:** The books show lifetime trading profit, distributions already
paid, retained profit and each active holder's current profit share and computed
amount. The distribution form shows available retained profit, offers an explicit
action to fill and split it, keeps every part editable, and refuses a total larger
than the retained profit as of the distribution date.

**Blocked by:** None (can start immediately)

**Status:** done

- [ ] The books owner panel shows trading profit, distributions, retained profit and each holder's share.
- [ ] The current split is labelled as using today's profit share.
- [ ] The distribution form shows the retained profit available today.
- [ ] An explicit action fills the total and splits it by current profit share.
- [ ] The form does not silently prefill or post a distribution.
- [ ] The server refuses a distribution larger than retained profit at the distribution date.
- [ ] The retained-profit read and the distribution inserts share one transaction.
- [ ] A refused distribution writes no ledger rows.
- [ ] A zero or negative available profit cannot be distributed.
- [ ] Existing statements keep using the share effective at their period end.
- [ ] `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.

## Comments

Landed with the product-margin work in `feat(accounting): product margin and guarded distributions`.

- The books owner panel now shows lifetime trading profit, distributions paid and
  retained profit beside each holder's current-share amount, labelled as using
  today's share.
- The distribution form shows available retained profit and offers an explicit
  "Use available profit" action that fills and splits the total; every part stays
  editable and the form never silently prefills or posts.
- The ledger distribution function reads retained profit as of the distribution
  date inside the same transaction and refuses a larger total, so a refused
  distribution writes no rows and a backdated payment is judged against the
  earlier figure.
