# 06: Tighten the cost constraints after correction

**What to build:** Once the correction queue is clear, the database enforces the
same rule the application already does: product option cost is required, and so
is the frozen cost on an order line. The migration fails with a readable message
if any legacy row still has no cost, so a deploy cannot leave the books half
migrated. Seed and deploy notes explain the upgrade order.

**Blocked by:** 01, 02

**Status:** done

- [x] Product option cost is `NOT NULL` with a non-negative check.
- [x] Order line frozen cost is `NOT NULL` with a non-negative check.
- [x] The migration refuses to run while an option or delivered line is uncosted, names the table, and fills returned and unsold lines from their option cost.
- [x] The seed creates fully costed variants and order lines.
- [x] Deploy notes tell an existing store to clear the correction queue before upgrading.
- [x] `pnpm db:generate` and `pnpm db:migrate` are the documented path.
- [x] `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` pass.
