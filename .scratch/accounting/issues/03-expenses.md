# 03: Expense capture

**What to build:** Recording money paid out, and finding it again later.

- Expense categories: create, rename, reorder, deactivate. A category in use
  cannot be deleted; deactivating keeps history readable.
- An expense form: date (defaults today), category, money account, amount, note,
  optional receipt reference. Amount entered in whole taka by the admin and
  stored in minor units through the existing money helpers.
- An expense list: newest first, filtered by month, category and money account,
  with a period total that matches the ledger.
- Every mutation is a server action that starts with the admin guard, parses with
  a schema carrying explicit maxima, and returns a safe failure message.
- Void an expense from the list, which posts the reversal and leaves both rows
  visible.

**Blocked by:** 02

**Status:** done

- [ ] Creating an expense posts exactly one `expense` entry against the chosen
      account and category.
- [ ] The list's period total equals the sum of the entries it displays.
- [ ] A malformed amount (negative, fractional, absurdly large) is rejected server
      side, not only in the form.
- [ ] A category in use cannot be deleted, and every action is admin-guarded.
- [ ] A deleted or deactivated category leaves existing expenses readable.
- [ ] Voiding an expense removes it from the period total and shows the reversal.
- [ ] The form and list work at 360 px without horizontal scrolling.
- [ ] `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.

## Comments

Landed as `feat(accounting): expense capture and category management`.

- `/admin/expenses` (feature-flag and demo gated) records an expense against one
  wallet and one category, filters the list by month, category and wallet, and
  shows net/paid-out/reversed totals from the ledger.
- `src/lib/accounting/actions.ts` holds the admin-guarded server actions:
  `createExpense`, `voidExpense`, and category create/rename/toggle/reorder/delete.
  The reviewed-module list in `tests/admin.test.ts` now names it.
- Categories render by `sort_order`, reorder with up/down and one save, and switch
  off without hiding history. Deleting an unused category works; a used one is
  refused with a count and a "switch it off instead" message. The database FK is
  the backstop.
- The list is a slice of `listEntries`, a new ledger read that joins account,
  category and holder names and returns inflow, outflow and net over exactly the
  rows it shows, so the page never does its own money arithmetic.
- Receipts stay an optional reference appended to the note; no new column and no
  required upload.
- `tests/accounting-expenses.test.ts` covers one-row posting, list totals and
  filters, void netting to zero with both rows visible, server-side amount
  rejection, used-category deletion refusal, deactivated-category readability and
  the admin guard on every exported action.
- Navigation is deliberately still absent; ticket 08 adds the "Money" group.
