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

**Status:** ready-for-agent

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
