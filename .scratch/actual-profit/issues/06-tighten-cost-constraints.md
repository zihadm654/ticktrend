# 06: Tighten the cost constraints after correction

**What to build:** Once the correction queue is clear, the database enforces the
same rule the application already does: product option cost is required, and so
is the frozen cost on an order line. The migration fails with a readable message
if any legacy row still has no cost, so a deploy cannot leave the books half
migrated. Seed and deploy notes explain the upgrade order.

**Blocked by:** 01, 02

**Status:** ready-for-agent

- [ ] Product option cost is `NOT NULL` with a non-negative check.
- [ ] Order line frozen cost is `NOT NULL` with a non-negative check.
- [ ] The migration refuses to run while uncosted legacy rows remain and names the table.
- [ ] The seed creates fully costed variants and order lines.
- [ ] Deploy notes tell an existing store to clear the correction queue before upgrading.
- [ ] `pnpm db:generate` and `pnpm db:migrate` are the documented path.
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` pass.
