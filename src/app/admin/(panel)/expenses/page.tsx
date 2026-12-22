import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { asc, count, eq } from "drizzle-orm";
import { Filter, Receipt, RotateCcw, Tags, Wallet } from "lucide-react";
import { db } from "@/db";
import { expenseCategories, ledgerEntries, moneyAccounts } from "@/db/schema";
import { requireAdmin } from "@/lib/admin/session";
import { EmptyState, PageHeader, Panel, Tag } from "@/components/admin/ui";
import { ExpenseCategories, ExpenseForm, VoidExpenseButton } from "@/components/admin/expense-manager";
import { isAccountingEnabled } from "@/lib/accounting/availability";
import { listEntries } from "@/lib/accounting/ledger";
import { getGoLiveDate } from "@/lib/accounting/settings";
import { ledgerIdSchema } from "@/lib/accounting/schema";
import { signedAmount } from "@/lib/accounting/kinds";
import { ADMIN_TIME_ZONE, formatDate } from "@/lib/admin/format";
import { formatMoney } from "@/lib/money";

export const metadata = { title: "Expenses" };

/** The current Dhaka month, or a valid YYYY-MM from the URL. */
function monthPeriod(value?: string): { month: string; from: string; to: string } {
  const current = new Date().toLocaleDateString("en-CA", { timeZone: ADMIN_TIME_ZONE }).slice(0, 7);
  const candidate = /^\d{4}-\d{2}$/.test(value ?? "") ? value! : current;
  const [, month] = candidate.split("-").map(Number);
  const valid = month >= 1 && month <= 12 ? candidate : current;
  const [y, m] = valid.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { month: valid, from: `${valid}-01`, to: `${valid}-${String(last).padStart(2, "0")}` };
}

const idOrUndefined = (value?: string) => (value && ledgerIdSchema.safeParse(value).success ? value : undefined);

export default async function ExpensesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  await requireAdmin();
  if (!isAccountingEnabled()) notFound();
  const goLive = await getGoLiveDate();
  if (!goLive) redirect("/admin/books");
  const p = await searchParams;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: ADMIN_TIME_ZONE });
  const sinceGoLive = p.range === "since-go-live";
  const period = sinceGoLive ? { month: "", from: goLive, to: today } : monthPeriod(p.month);
  const categoryFilter = idOrUndefined(p.category);
  const accountFilter = idOrUndefined(p.account);

  const [categories, accounts, list] = await Promise.all([
    db
      .select({
        id: expenseCategories.id,
        name: expenseCategories.name,
        isActive: expenseCategories.isActive,
        isOverhead: expenseCategories.isOverhead,
        sortOrder: expenseCategories.sortOrder,
        usedCount: count(ledgerEntries.id),
      })
      .from(expenseCategories)
      .leftJoin(ledgerEntries, eq(ledgerEntries.expenseCategoryId, expenseCategories.id))
      .groupBy(expenseCategories.id)
      .orderBy(asc(expenseCategories.sortOrder), asc(expenseCategories.name)),
    db
      .select({
        id: moneyAccounts.id,
        name: moneyAccounts.name,
        kind: moneyAccounts.kind,
        isActive: moneyAccounts.isActive,
      })
      .from(moneyAccounts)
      .orderBy(asc(moneyAccounts.kind), asc(moneyAccounts.name)),
    listEntries({
      period,
      kinds: ["expense"],
      expenseCategoryId: categoryFilter,
      moneyAccountId: accountFilter,
    }),
  ]);

  return (
    <>
      <PageHeader
        title="Expenses"
        description="Money that actually left a wallet. Stock bought from a supplier belongs in inventory, not here."
        actions={<Tag tone="info">Books since {formatDate(new Date(`${goLive}T00:00:00`))}</Tag>}
      />

      <div className="admin-kpis compact">
        {[
          ["Net expenses", formatMoney(list.net)],
          ["Paid out", formatMoney(list.outflow)],
          ["Voided / reversed", formatMoney(list.inflow)],
          ["Entries", String(list.entries.length)],
        ].map(([label, value]) => (
          <div key={label} className="admin-kpi static">
            <span className="admin-kpi-label">{label}</span>
            <strong className="admin-kpi-value">{value}</strong>
          </div>
        ))}
      </div>

      <Panel title="Record an expense" description="One payment, one wallet, one category. Posted straight to the ledger.">
        <ExpenseForm
          categories={categories.map((category) => ({ ...category, usedCount: Number(category.usedCount) }))}
          accounts={accounts}
          today={today}
        />
      </Panel>

      <form className="admin-filters" method="get" action="/admin/expenses" role="search">
        {sinceGoLive ? (
          <>
            <input type="hidden" name="range" value="since-go-live" />
            <span className="admin-muted">
              Whole books · {formatDate(new Date(`${goLive}T00:00:00`))} – {formatDate(new Date(`${today}T00:00:00`))}
            </span>
          </>
        ) : (
          <label className="admin-search-field">
            <span className="admin-sr-only">Month</span>
            <input type="month" name="month" defaultValue={period.month} aria-label="Filter by month" />
          </label>
        )}
        <select name="category" defaultValue={categoryFilter ?? ""} aria-label="Filter by category">
          <option value="">All categories</option>
          {categories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </select>
        <select name="account" defaultValue={accountFilter ?? ""} aria-label="Filter by wallet">
          <option value="">All wallets</option>
          {accounts.map((account) => (
            <option key={account.id} value={account.id}>
              {account.name}
            </option>
          ))}
        </select>
        <button type="submit" className="admin-btn sm">
          <Filter size={14} /> Apply
        </button>
        <Link className="admin-btn sm ghost" href="/admin/expenses">
          This month
        </Link>
        <Link className="admin-btn sm ghost" href="/admin/expenses?range=since-go-live">
          Since go-live
        </Link>
      </form>

      <Panel
        title="Expense entries"
        description={`${formatDate(new Date(`${period.from}T00:00:00`))} – ${formatDate(new Date(`${period.to}T00:00:00`))}`}
      >
        <div className="admin-table-card">
          {list.entries.length ? (
            <table className="admin-table admin-table-cards">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Category</th>
                  <th>Wallet</th>
                  <th>Note</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.entries.map((entry) => (
                  <tr key={entry.id}>
                    <td data-label="Date" className="admin-nowrap">
                      {formatDate(new Date(`${entry.occurredAt}T00:00:00`))}
                    </td>
                    <td data-label="Category">{entry.expenseCategoryName ?? <span className="admin-muted">None</span>}</td>
                    <td data-label="Wallet">
                      <span className="admin-inline">
                        <Wallet size={14} aria-hidden /> {entry.moneyAccountName ?? "Unknown"}
                      </span>
                    </td>
                    <td data-label="Note">
                      {entry.note ? <span className="admin-note">{entry.note}</span> : <span className="admin-muted">—</span>}
                    </td>
                    <td data-label="Amount" className="admin-strong admin-nowrap">
                      {formatMoney(signedAmount(entry.direction, entry.amount))}
                    </td>
                    <td data-label="Status">
                      {entry.reversesId ? (
                        <Tag tone="info">Reversal</Tag>
                      ) : entry.voidedAt ? (
                        <Tag tone="warn">Voided</Tag>
                      ) : (
                        <Tag tone="good">Posted</Tag>
                      )}
                    </td>
                    <td>
                      {!entry.reversesId && !entry.voidedAt ? (
                        <VoidExpenseButton id={entry.id} />
                      ) : (
                        <span className="admin-muted">
                          <RotateCcw size={13} aria-hidden /> Kept for audit
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <EmptyState
              icon={<Receipt size={22} />}
              title="No expenses in this period"
              action={
                <Link className="admin-btn sm" href="/admin/expenses">
                  Clear filters
                </Link>
              }
            >
              Record one above; it appears here with its wallet and category.
            </EmptyState>
          )}
        </div>
      </Panel>

      <Panel
        title="Expense categories"
        description="Rename, reorder, or switch a category off. A used category is never deleted. Overhead categories are allocated across delivered units; switch Courier off so its bill is not counted twice."
        actions={<Tags size={16} aria-hidden />}
      >
        <ExpenseCategories
          key={categories.map((category) => `${category.id}:${category.name}:${category.isActive}:${category.isOverhead}:${category.sortOrder}`).join("|")}
          rows={categories.map((category) => ({ ...category, usedCount: Number(category.usedCount) }))}
        />
      </Panel>
    </>
  );
}

export const instant = false;
