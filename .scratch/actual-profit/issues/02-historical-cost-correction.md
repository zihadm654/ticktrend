# 02: Correct historical order lines with no frozen cost

**What to build:** An admin-only correction queue lists delivered order lines
whose frozen cost is missing. For each line the admin can enter the real cost.
Applying it updates the line, posts the missing cost of goods at the delivery
date, and records who changed what. A line can be corrected once only; a line
delivered before go-live updates without a ledger entry.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] Delivered lines with no frozen cost appear in an admin-only correction queue.
- [ ] The queue shows the order, product, option, quantity and a suggested current cost.
- [ ] Applying a correction updates that line and posts one cost-of-goods entry at the delivery date.
- [ ] A pre-go-live line updates without posting a ledger entry.
- [ ] An audit record names the order line, old cost, new cost, actor and note.
- [ ] Re-applying a correction is refused and posts nothing.
- [ ] A non-admin cannot run the correction.
- [ ] The queue and correction form work at 360 px and desktop.
- [ ] `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.
