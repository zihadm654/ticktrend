import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, desc } from "drizzle-orm";
import { CalendarDays, HandCoins, ReceiptText, Users } from "lucide-react";
import { db } from "@/db";
import { capitalHolders, moneyAccounts } from "@/db/schema";
import { requireAdmin } from "@/lib/admin/session";
import { EmptyState, PageHeader, Panel, Tag } from "@/components/admin/ui";
import { BooksSetup, GoLiveDateForm } from "@/components/admin/books-setup";
import { isAccountingEnabled } from "@/lib/accounting/availability";
import { getAccountBalances, listEntries } from "@/lib/accounting/ledger";
import { ACCOUNT_KIND_LABELS, signedAmount } from "@/lib/accounting/kinds";
import { getGoLiveDate } from "@/lib/accounting/settings";
import { ADMIN_TIME_ZONE, formatDate } from "@/lib/admin/format";
import { formatMoney } from "@/lib/money";

export const metadata = { title: "Books" };

export default async function BooksPage() {
  await requireAdmin();
  if (!isAccountingEnabled()) notFound();

  const goLive = await getGoLiveDate();
  const [accounts, holders] = await Promise.all([
    db
      .select({
        id: moneyAccounts.id,
        name: moneyAccounts.name,
        kind: moneyAccounts.kind,
        isActive: moneyAccounts.isActive,
      })
      .from(moneyAccounts)
      .orderBy(asc(moneyAccounts.kind), asc(moneyAccounts.name)),
    db.select().from(capitalHolders).orderBy(desc(capitalHolders.isActive), asc(capitalHolders.name)),
  ]);

  if (!goLive) {
    const today = new Date().toLocaleDateString("en-CA", { timeZone: ADMIN_TIME_ZONE });
    return (
      <>
        <PageHeader
          title="Books"
          description="The shop's private ledger: what came in, what went out, what is left, and who owns it. Start by choosing the day the books begin."
        />
        <div className="admin-callout" data-tone="warn">
          <p>
            The books have not started. Until you choose a go-live date and record the opening position, this section
            shows setup rather than figures — nothing here is a zero-profit month.
          </p>
        </div>
        {!holders.length ? (
          <div className="admin-callout" data-tone="bad">
            <p>
              Add at least one owner first. Opening capital is recorded per holder, and ownership must total 100%.{" "}
              <Link href="/admin/holders">Set up holders</Link>.
            </p>
          </div>
        ) : null}
        <BooksSetup
          accounts={accounts}
          holders={holders.map((holder) => ({
            id: holder.id,
            name: holder.name,
            ownershipBp: holder.ownershipBp,
            isActive: holder.isActive,
          }))}
          today={today}
        />
      </>
    );
  }

  const [balances, opening] = await Promise.all([
    getAccountBalances(),
    listEntries({ kinds: ["opening_balance", "opening_capital"], limit: 200 }),
  ]);
  const openingBalances = opening.entries.filter((entry) => entry.kind === "opening_balance");
  const openingCapital = opening.entries.filter((entry) => entry.kind === "opening_capital");
  const goLiveLabel = formatDate(new Date(`${goLive}T00:00:00`));

  return (
    <>
      <PageHeader
        title="Books"
        description={`The books begin on ${goLiveLabel}. Nothing before that date is counted here; the dashboard keeps the full order history.`}
        actions={
          <span className="admin-inline">
            <Tag tone="info">
              <CalendarDays size={13} aria-hidden /> Books since {goLiveLabel}
            </Tag>
            <Link className="admin-btn sm" href="/admin/expenses">
              <HandCoins size={14} /> Expenses
            </Link>
            <Link className="admin-btn sm ghost" href="/admin/holders">
              <Users size={14} /> Holders
            </Link>
          </span>
        }
      />

      <Panel
        title="Cash on hand"
        description="Derived from every cash movement since the books began. Opening capital is a claim, not cash."
      >
        <div className="admin-table-card">
          <table className="admin-table admin-table-cards">
            <thead>
              <tr>
                <th>Wallet</th>
                <th>Kind</th>
                <th>Balance</th>
              </tr>
            </thead>
            <tbody>
              {balances.map((account) => (
                <tr key={account.id}>
                  <td data-label="Wallet">
                    {account.name}
                    {account.isActive ? "" : " (inactive)"}
                  </td>
                  <td data-label="Kind">{ACCOUNT_KIND_LABELS[account.kind]}</td>
                  <td data-label="Balance" className="admin-strong admin-nowrap">
                    {formatMoney(account.balance)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel
        title="Opening position"
        description="The rows written on the go-live date. Opening balances move cash; opening capital does not."
        actions={<ReceiptText size={16} aria-hidden />}
      >
        {openingBalances.length || openingCapital.length ? (
          <div className="admin-table-card">
            <table className="admin-table admin-table-cards">
              <thead>
                <tr>
                  <th>What</th>
                  <th>Wallet</th>
                  <th>Amount</th>
                </tr>
              </thead>
              <tbody>
                {openingBalances.map((entry) => (
                  <tr key={entry.id}>
                    <td data-label="What">Opening balance</td>
                    <td data-label="Wallet">{entry.moneyAccountName ?? "Unknown"}</td>
                    <td data-label="Amount" className="admin-strong admin-nowrap">
                      {formatMoney(signedAmount(entry.direction, entry.amount))}
                    </td>
                  </tr>
                ))}
                {openingCapital.map((entry) => (
                  <tr key={entry.id}>
                    <td data-label="What">Opening capital · {entry.holderName ?? "Holder"}</td>
                    <td data-label="Wallet">
                      <span className="admin-muted">No money moved</span>
                    </td>
                    <td data-label="Amount" className="admin-strong admin-nowrap">
                      {formatMoney(entry.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={<ReceiptText size={22} />} title="No opening position was recorded">
            Every wallet started at zero. Later contributions can be recorded from a holder&apos;s page.
          </EmptyState>
        )}
      </Panel>

      <Panel
        title="Start date"
        description="The marker shown throughout the section. It can only move while the ledger is still empty."
      >
        <GoLiveDateForm date={goLive} />
      </Panel>
    </>
  );
}
