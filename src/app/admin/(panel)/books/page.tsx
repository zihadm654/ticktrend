import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, desc } from "drizzle-orm";
import { CalendarDays, HandCoins, ReceiptText, TriangleAlert, Users } from "lucide-react";
import { db } from "@/db";
import { capitalHolders, moneyAccounts } from "@/db/schema";
import { requireAdmin } from "@/lib/admin/session";
import { EmptyState, PageHeader, Panel, Tag } from "@/components/admin/ui";
import { BooksSetup, GoLiveDateForm } from "@/components/admin/books-setup";
import { ReconcileOrders } from "@/components/admin/books-reconcile";
import { isAccountingEnabled } from "@/lib/accounting/availability";
import {
  getAccountBalances,
  getPeriodTotals,
  getRetainedProfit,
  getStockAtCost,
  getUnknownCostCoverage,
  listEntries,
  listHolderShares,
} from "@/lib/accounting/ledger";
import { ACCOUNT_KIND_LABELS, KIND_LABELS, signedAmount } from "@/lib/accounting/kinds";
import { parsePeriodParams } from "@/lib/accounting/period";
import { getGoLiveDate } from "@/lib/accounting/settings";
import { getUnreconciledSummary } from "@/lib/accounting/orders";
import { ADMIN_TIME_ZONE, formatDate } from "@/lib/admin/format";
import { formatMoney } from "@/lib/money";

export const metadata = { title: "Books" };

const pct = (bp: number) => `${(bp / 100).toLocaleString("en-GB", { maximumFractionDigits: 2 })}%`;
const day = (date: string) => formatDate(new Date(`${date}T00:00:00`));

export default async function BooksPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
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

  const params = await searchParams;
  const period = parsePeriodParams(params.from, params.to);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: ADMIN_TIME_ZONE });
  const [totals, balances, stock, retainedProfit, holderShares, recent, unknownCost, unreconciled] =
    await Promise.all([
      getPeriodTotals(period),
      getAccountBalances(period),
      getStockAtCost(),
      getRetainedProfit(),
      listHolderShares(),
      listEntries({ period, limit: 25 }),
      getUnknownCostCoverage(period),
      getUnreconciledSummary(),
    ]);
  const goLiveLabel = day(goLive);
  const totalCash = balances.reduce((total, account) => total + account.balance, 0);
  const periodCashMovement = balances.reduce((total, account) => total + (account.periodMovement ?? 0), 0);
  const gap = totals.earned - totals.collected;
  const gapLabel = gap >= 0 ? "Earned, not yet collected" : "Collected for earlier orders";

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

      <form className="admin-filters" method="get" action="/admin/books" role="search">
        <label className="admin-search-field">
          <span className="admin-sr-only">From date</span>
          <input type="date" name="from" defaultValue={period.from} aria-label="From date" />
        </label>
        <label className="admin-search-field">
          <span className="admin-sr-only">To date</span>
          <input type="date" name="to" defaultValue={period.to} aria-label="To date" />
        </label>
        <button type="submit" className="admin-btn sm">
          Apply period
        </button>
        <Link className="admin-btn sm ghost" href="/admin/books">
          This month
        </Link>
        <Link className="admin-btn sm ghost" href={`/admin/books?from=${goLive}&to=${today}`}>
          Since go-live
        </Link>
        <span className="admin-muted">
          {period.from === period.to ? day(period.from) : `${day(period.from)} – ${day(period.to)}`}
        </span>
      </form>

      {unreconciled.orders ? (
        <ReconcileOrders orders={unreconciled.orders} total={unreconciled.total} from={goLive} to={today} />
      ) : null}

      <div className="admin-kpis">
        <div className="admin-kpi static" data-tone={totals.tradingProfit < 0 ? "bad" : undefined}>
          <span className="admin-kpi-label">Trading profit</span>
          <strong className="admin-kpi-value">{formatMoney(totals.tradingProfit)}</strong>
          <span className="admin-kpi-hint">Collections − cost of goods − expenses</span>
        </div>
        <div className="admin-kpi static">
          <span className="admin-kpi-label">Collected</span>
          <strong className="admin-kpi-value">{formatMoney(totals.collected)}</strong>
          <span className="admin-kpi-hint">Money that actually arrived</span>
        </div>
        <div className="admin-kpi static">
          <span className="admin-kpi-label">Cost of goods</span>
          <strong className="admin-kpi-value">{formatMoney(totals.cogs)}</strong>
          <span className="admin-kpi-hint">Frozen cost of delivered watches</span>
        </div>
        <div className="admin-kpi static">
          <span className="admin-kpi-label">Expenses</span>
          <strong className="admin-kpi-value">{formatMoney(totals.expenses)}</strong>
          <span className="admin-kpi-hint">Paid from a wallet in this period</span>
        </div>
      </div>

      {unknownCost.units > 0 ? (
        <div className="admin-callout" data-tone="warn">
          <p>
            <strong>
              Cost is unknown for {unknownCost.units} delivered {unknownCost.units === 1 ? "unit" : "units"} in this
              period
            </strong>{" "}
            across {unknownCost.orders} {unknownCost.orders === 1 ? "order" : "orders"}. Their cost is missing from the
            figure above, so trading profit is higher than the truth. A cost price set on a variant now applies to
            watches confirmed from then on; it never rewrites a past line, so this gap stays until those lines are
            corrected at the source.
          </p>
        </div>
      ) : null}

      <Panel
        title="Earned vs collected"
        description="Earned counts confirmed-or-later orders by order date, the same way the dashboard does. Collected counts sale cash that reached a wallet."
      >
        <div className="admin-kpis compact">
          <div className="admin-kpi static">
            <span className="admin-kpi-label">Earned</span>
            <strong className="admin-kpi-value">{formatMoney(totals.earned)}</strong>
            <span className="admin-kpi-hint">Confirmed, packed, shipped or delivered</span>
          </div>
          <div className="admin-kpi static">
            <span className="admin-kpi-label">Collected</span>
            <strong className="admin-kpi-value">{formatMoney(totals.collected)}</strong>
            <span className="admin-kpi-hint">Net of sale returns</span>
          </div>
          <div className="admin-kpi static">
            <span className="admin-kpi-label">{gapLabel}</span>
            <strong className="admin-kpi-value">{formatMoney(Math.abs(gap))}</strong>
            <span className="admin-kpi-hint">
              {gap >= 0
                ? "Earned orders whose cash has not reached a wallet yet"
                : "Cash from orders earned before this period"}
            </span>
          </div>
        </div>
        <div className="admin-callout" data-tone="info">
          <p>
            The gap runs in two directions. When earned is higher, those orders are confirmed but their cash has not
            arrived; collection happens on delivery. When collected is higher, the cash belongs to orders earned before
            this period. Returns move both figures. Deliveries that never reached the ledger widen the gap — the warning
            above repairs them.
          </p>
        </div>
      </Panel>

      <div className="admin-detail-grid">
        <Panel
          title="Cash by money account"
          description="Derived from every cash movement since the books began. Opening capital is a claim, not cash."
        >
          <div className="admin-table-card">
            <table className="admin-table admin-table-cards">
              <thead>
                <tr>
                  <th>Wallet</th>
                  <th>Kind</th>
                  <th>Balance</th>
                  <th>This period</th>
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
                    <td data-label="This period" className="admin-nowrap">
                      {formatMoney(account.periodMovement ?? 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td data-label="Wallet" className="admin-strong">
                    Total cash
                  </td>
                  <td data-label="Kind" className="admin-muted">
                    All wallets
                  </td>
                  <td data-label="Balance" className="admin-strong admin-nowrap">
                    {formatMoney(totalCash)}
                  </td>
                  <td data-label="This period" className="admin-nowrap">
                    {formatMoney(periodCashMovement)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </Panel>

        <Panel
          title="Stock at cost"
          description="Reported separately from the ledger. Stock bought but unsold is cash that left a wallet and is not yet an expense."
        >
          <dl className="admin-config">
            <div>
              <dt>Stock at cost</dt>
              <dd>
                <strong>{formatMoney(stock.value)}</strong>
              </dd>
            </div>
            <div>
              <dt>Units with a cost</dt>
              <dd>{stock.unitsWithKnownCost.toLocaleString("en-GB")}</dd>
            </div>
            <div>
              <dt>Units without a cost</dt>
              <dd>
                {stock.unitsWithUnknownCost ? (
                  <Tag tone="warn">{stock.unitsWithUnknownCost.toLocaleString("en-GB")} unknown</Tag>
                ) : (
                  "None"
                )}
              </dd>
            </div>
          </dl>
          {stock.unitsWithUnknownCost ? (
            <div className="admin-callout" data-tone="warn">
              <p>
                {stock.unitsWithUnknownCost.toLocaleString("en-GB")} in-stock units have no cost price, so their value
                is missing from the figure above. They are not valued at zero.
              </p>
            </div>
          ) : null}
        </Panel>
      </div>

      <Panel
        title="Retained profit and owners"
        description="Retained profit is cumulative trading profit minus distributions. It belongs to the holders, but it is not spendable cash: much of it may still be unsold stock."
        actions={<Users size={16} aria-hidden />}
      >
        <div className="admin-kpis compact">
          <div className="admin-kpi static">
            <span className="admin-kpi-label">Retained profit</span>
            <strong className="admin-kpi-value">{formatMoney(retainedProfit)}</strong>
            <span className="admin-kpi-hint">Computed from the ledger, never posted</span>
          </div>
        </div>
        {holderShares.length ? (
          <div className="admin-table-card">
            <table className="admin-table admin-table-cards">
              <thead>
                <tr>
                  <th>Holder</th>
                  <th>Ownership</th>
                  <th>Profit share</th>
                  <th>Share of retained profit</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {holderShares.map(({ holder, profitShareOfRetained }) => (
                  <tr key={holder.id}>
                    <td data-label="Holder" className="admin-strong">
                      {holder.name}
                    </td>
                    <td data-label="Ownership">{pct(holder.ownershipBp)}</td>
                    <td data-label="Profit share">{pct(holder.profitShareBp)}</td>
                    <td data-label="Share of retained profit" className="admin-nowrap">
                      {formatMoney(profitShareOfRetained)} <Tag tone="info">Computed</Tag>
                    </td>
                    <td>
                      <Link className="admin-btn sm ghost" href={`/admin/holders/${holder.id}/statement`}>
                        Statement
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={<Users size={22} />} title="No active holders">
            <Link href="/admin/holders">Add an owner</Link> so retained profit has a share.
          </EmptyState>
        )}
      </Panel>

      <Panel
        title="Recent entries"
        description="Newest first in the chosen period. Voided rows stay visible with their reversal, so the history can be audited."
        actions={<ReceiptText size={16} aria-hidden />}
      >
        <div className="admin-table-card">
          {recent.entries.length ? (
            <table className="admin-table admin-table-cards">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Kind</th>
                  <th>Wallet</th>
                  <th>Detail</th>
                  <th>Amount</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {recent.entries.map((entry) => {
                  const detail =
                    [entry.expenseCategoryName, entry.holderName, entry.note].filter(Boolean).join(" · ") || "—";
                  return (
                    <tr key={entry.id}>
                      <td data-label="Date" className="admin-nowrap">
                        {day(entry.occurredAt)}
                      </td>
                      <td data-label="Kind">{KIND_LABELS[entry.kind]}</td>
                      <td data-label="Wallet">{entry.moneyAccountName ?? "Unknown"}</td>
                      <td data-label="Detail">
                        <span className="admin-note">{detail}</span>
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
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <EmptyState icon={<ReceiptText size={22} />} title="No entries in this period">
              Try another period, record an expense, or deliver an order.
            </EmptyState>
          )}
        </div>
      </Panel>

      <OpeningPosition goLive={goLive} />

      <Panel
        title="Start date"
        description="The permanent marker shown throughout the section. It can only move while the ledger is still empty."
      >
        <GoLiveDateForm date={goLive} />
      </Panel>
    </>
  );
}

async function OpeningPosition({ goLive }: { goLive: string }) {
  const opening = await listEntries({ kinds: ["opening_balance", "opening_capital"], limit: 200 });
  const openingBalances = opening.entries.filter((entry) => entry.kind === "opening_balance");
  const openingCapital = opening.entries.filter((entry) => entry.kind === "opening_capital");

  return (
    <Panel
      title="Opening position"
      description={`The rows written on the go-live date, ${day(goLive)}. Opening balances move cash; opening capital does not.`}
      actions={<TriangleAlert size={16} aria-hidden />}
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
  );
}
