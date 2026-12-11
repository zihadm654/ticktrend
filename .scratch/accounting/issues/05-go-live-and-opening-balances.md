# 05: Go-live and opening balances

**What to build:** The moment the books begin, and the starting position that goes
with it.

- A setup screen shown while no go-live date exists. It asks for the date and the
  opening position: a balance per money account and an opening capital figure per
  holder.
- Saving writes one `opening_balance` entry per account and one non-cash
  `opening_capital` entry per holder, all dated on go-live, in one transaction.
  Saving twice is refused rather than duplicated.
- Once set, the go-live date is shown permanently in the section header, and no
  entry may be dated before it.
- Orders created before go-live remain visible on the dashboard and are excluded
  from accounting figures; the section does not claim to know their cost.
- Moving a go-live date after entries exist is refused with a message explaining
  that history would be invalidated.

**Blocked by:** 02

**Status:** done

- [ ] Without a go-live date, the section shows setup instead of figures, and does
      not read as zero profit.
- [ ] Saving creates the expected entries, all dated go-live, and a second save is
      refused.
- [ ] Any entry dated before go-live is rejected with a clear message.
- [ ] Pre-go-live orders do not appear in collections, earned or trading profit.
- [ ] Orders with no frozen cost are reported as unknown margin, never as zero
      margin.
- [ ] The setup and header work at 360 px.
- [ ] Every action is admin-guarded and validated server side.
- [ ] `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.

## Comments

Landed as `feat(accounting): go-live and opening balances`.

- `/admin/books` is the section's front door. Without a go-live date it shows
  setup instead of figures: the date, one opening balance per wallet, and each
  holder's opening capital, with a running total and a warning when nobody owns
  the shop yet. Nothing on that screen reads as a zero-profit month.
- `startBooks` writes the settings row and every opening row in one transaction,
  all dated go-live. A second save and a ledger that already has entries are both
  refused. Opening balances are cash-affecting; opening capital is the new
  non-cash `opening_capital` kind, because it is the holders' claim on the
  starting position, not a second deposit of the same cash.
- The go-live date is permanent in the section header and on the expenses and
  holders pages. `moveGoLiveDate` only works while the ledger is empty and names
  the entry count when it refuses, so history is never quietly invalidated.
- Expenses and holder movements redirect to setup until the books begin; the
  holders page stays reachable so the owners required by setup can be created.
  A wallet table that has never been seeded can be filled from the configured
  payment methods plus a bank account with one click, and never duplicates an
  existing wallet.
- `tests/accounting-golive.test.ts` covers the opening rows and balances,
  refusal of a second save, pre-go-live dates, moving the date only while empty,
  negative and zero opening balances, and duplicate/unknown accounts or holders.
  The existing ledger test still proves pre-go-live orders are excluded from
  earned and trading profit.
- Unknown frozen cost stays null in the schema; ticket 06 freezes it on
  confirmation and ticket 07 surfaces the unknown-margin warning.
