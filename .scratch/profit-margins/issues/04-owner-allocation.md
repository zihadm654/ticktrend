# 04: Owner allocation and guarded distribution

**What to build:** The books show lifetime trading profit, distributions already
paid, retained profit and each active holder's current profit share and computed
amount. The distribution form shows available retained profit, offers an explicit
action to fill and split it, keeps every part editable, and refuses a total larger
than the retained profit as of the distribution date.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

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
