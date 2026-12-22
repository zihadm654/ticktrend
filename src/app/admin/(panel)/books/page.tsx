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
import { CostCorrections } from "@/components/admin/cost-corrections";
import { StockPurchaseForm } from "@/components/admin/stock-purchase";
import { isAccountingEnabled } from "@/lib/accounting/availability";
import {
  getAccountBalances,
  getLedgerStockValue,
  getLifetimeProfit,
  getPeriodTotals,
  getStockAtCost,
  listEntries,
  listHolderShares,
} from "@/lib/accounting/ledger";
import { getActualProfitReport } from "@/lib/accounting/margin-report";
import { ACCOUNT_KIND_LABELS, KIND_LABELS, signedAmount } from "@/lib/accounting/kinds";
import { parsePeriodParams } from "@/lib/accounting/period";
import { getGoLiveDate } from "@/lib/accounting/settings";
import { getUnreconciledSummary, listCostCorrections } from "@/lib/accounting/orders";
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
  const [
    totals,
    balances,
    stock,
    ledgerStock,
    lifetimeProfit,
    holderShares,
    recent,
    unreconciled,
    actualProfit,
    costCorrections,
  ] = await Promise.all([
    getPeriodTotals(period),
    getAccountBalances(period),
    getStockAtCost(),
    getLedgerStockValue(),
    getLifetimeProfit(),
    listHolderShares(),
    listEntries({ period, limit: 25 }),
    getUnreconciledSummary(),
    getActualProfitReport(period),
    listCostCorrections(),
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

      {costCorrections.length ? (
        <Panel
          id="cost-corrections"
          title="Cost correction required"
          description="These historical lines have no frozen cost. Enter the real buying cost once for each line; a delivered line posts the missing cost of goods at its delivery date, and the timeline records the change."
          actions={<Tag tone="warn">{costCorrections.length} lines</Tag>}
        >
          <CostCorrections rows={costCorrections} />
        </Panel>
      ) : null}

      <div className="admin-kpis">
        <div className="admin-kpi static" data-tone={totals.tradingProfit < 0 ? "bad" : undefined}>
          <span className="admin-kpi-label">Trading profit</span>
          <strong className="admin-kpi-value">{formatMoney(totals.tradingProfit)}</strong>
          <span className="admin-kpi-hint">Collections − cost of goods − expenses; owner shares use this</span>
        </div>
        <div className="admin-kpi static" data-tone={actualProfit.totals.actualProfit < 0 ? "bad" : undefined}>
          <span className="admin-kpi-label">Actual profit</span>
          <strong className="admin-kpi-value">{formatMoney(actualProfit.totals.actualProfit)}</strong>
          <span className="admin-kpi-hint">Order-derived, after courier and overhead</span>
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
        <div className="admin-kpi static">
          <span className="admin-kpi-label">Collected</span>
          <strong className="admin-kpi-value">{formatMoney(totals.collected)}</strong>
          <span className="admin-kpi-hint">Money that actually arrived</span>
        </div>
      </div>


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
          description="The ledger figure is opening stock plus purchases, minus delivered cost, plus restocked returns. The catalog figure is today's option cost × quantity and legitimately differs after a cost edit."
        >
          <dl className="admin-config">
            <div>
              <dt>Stock value per the books</dt>
              <dd>
                <strong>{formatMoney(ledgerStock)}</strong>
              </dd>
            </div>
            <div>
              <dt>Catalog value today</dt>
              <dd>{formatMoney(stock.value)}</dd>
            </div>
            <div>
              <dt>Difference</dt>
              <dd className={stock.value === ledgerStock ? undefined : "admin-strong"}>
                {formatMoney(stock.value - ledgerStock)}
              </dd>
            </div>
            <div>
              <dt>Units in stock</dt>
              <dd>{stock.units.toLocaleString("en-GB")}</dd>
            </div>
          </dl>
          <StockPurchaseForm
            accounts={accounts.map((account) => ({
              id: account.id,
              name: account.name,
              kind: account.kind,
              isActive: account.isActive,
            }))}
            today={today}
          />
        </Panel>
      </div>

      <Panel
        title="Actual profit"
        description="Order-derived, not a ledger balance. What the customer paid, minus frozen purchase cost, the order's courier cost and a share of the delivery month's overhead. Owner shares still use trading profit."
        actions={<Tag tone="info">Order-derived</Tag>}
      >
        {actualProfit.rows.length ? (
          <div className="admin-table-card">
            <table className="admin-table admin-table-cards">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Options</th>
                  <th>Units</th>
                  <th>Product sales</th>
                  <th>Purchase cost</th>
                  <th>Delivery net</th>
                  <th>Overhead</th>
                  <th>Actual profit</th>
                  <th>Actual unit cost</th>
                </tr>
              </thead>
              <tbody>
                {actualProfit.rows.map((row) => (
                  <tr key={`${row.productName}-${row.variantLabel}`}>
                    <td data-label="Product" className="admin-strong">
                      {row.productName}
                    </td>
                    <td data-label="Options" className="admin-muted">
                      {row.variantLabel}
                    </td>
                    <td data-label="Units">{row.units.toLocaleString("en-GB")}</td>
                    <td data-label="Product sales" className="admin-nowrap">
                      {formatMoney(row.productSales)}
                    </td>
                    <td data-label="Purchase cost" className="admin-nowrap">
                      {formatMoney(row.productCost)}
                    </td>
                    <td data-label="Delivery net" className="admin-nowrap">
                      {formatMoney(row.deliveryNet)}
                    </td>
                    <td data-label="Overhead" className="admin-nowrap">
                      {formatMoney(row.overhead)}
                    </td>
                    <td data-label="Actual profit" className="admin-strong admin-nowrap">
                      {formatMoney(row.actualProfit)}
                    </td>
                    <td data-label="Actual unit cost" className="admin-nowrap">
                      {formatMoney(row.actualUnitCost)}
                      <small className="admin-muted"> · {formatMoney(row.unitProfit)}/unit profit</small>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td data-label="Product" className="admin-strong">
                    Total
                  </td>
                  <td data-label="Options" className="admin-muted">
                    All options
                  </td>
                  <td data-label="Units">{actualProfit.totals.units.toLocaleString("en-GB")}</td>
                  <td data-label="Product sales" className="admin-nowrap">
                    {formatMoney(actualProfit.totals.productSales)}
                  </td>
                  <td data-label="Purchase cost" className="admin-nowrap">
                    {formatMoney(actualProfit.totals.productCost)}
                  </td>
                  <td data-label="Delivery net" className="admin-nowrap">
                    {formatMoney(actualProfit.totals.deliveryNet)}
                  </td>
                  <td data-label="Overhead" className="admin-nowrap">
                    {formatMoney(actualProfit.totals.overhead)}
                  </td>
                  <td data-label="Actual profit" className="admin-strong admin-nowrap">
                    {formatMoney(actualProfit.totals.actualProfit)}
                  </td>
                  <td data-label="Actual unit cost" className="admin-nowrap">
                    {formatMoney(actualProfit.totals.actualUnitCost)}
                    <small className="admin-muted"> · {formatMoney(actualProfit.totals.unitProfit)}/unit</small>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <EmptyState icon={<ReceiptText size={22} />} title="No costed delivered orders in this period">
            Actual profit appears once a delivered order has every line costed. The overhead and delivery checks below
            still show what the period recorded.
          </EmptyState>
        )}

        {actualProfit.correctionOrders ? (
          <div className="admin-callout" data-tone="warn">
            <p>
              {actualProfit.correctionOrders}{" "}
              {actualProfit.correctionOrders === 1 ? "order is" : "orders are"} held back and{" "}
              {actualProfit.correctionUnits} {actualProfit.correctionUnits === 1 ? "unit has" : "units have"} no frozen
              cost. They are not valued at zero.{" "}
              <Link href="#cost-corrections">Correct the cost</Link> before relying on this report.
            </p>
          </div>
        ) : null}

        <dl className="admin-config costing">
          <div>
            <dt>Overhead in this period</dt>
            <dd>
              <strong>{formatMoney(actualProfit.overheadMonths.reduce((sum, month) => sum + month.pool, 0))}</strong>
            </dd>
          </div>
          <div>
            <dt>Delivered units carrying overhead</dt>
            <dd>
              {actualProfit.overheadMonths
                .reduce((sum, month) => sum + month.units, 0)
                .toLocaleString("en-GB")}
            </dd>
          </div>
          <div>
            <dt>Unallocated overhead</dt>
            <dd>
              {actualProfit.overheadMonths.some((month) => month.unallocated) ? (
                <Tag tone="warn">
                  {formatMoney(actualProfit.overheadMonths.reduce((sum, month) => sum + month.unallocated, 0))}
                </Tag>
              ) : (
                "None"
              )}
            </dd>
          </div>
          <div>
            <dt>Delivery &amp; non-overhead expenses</dt>
            <dd>{formatMoney(actualProfit.deliveryExpenses)}</dd>
          </div>
          <div>
            <dt>Courier cost attributed to orders</dt>
            <dd>{formatMoney(actualProfit.attributedCourier)}</dd>
          </div>
          <div>
            <dt>Unattributed delivery cost</dt>
            <dd>
              <strong>{formatMoney(actualProfit.unattributedDelivery)}</strong>
            </dd>
          </div>
        </dl>

        {actualProfit.overheadMonths.some((month) => month.pool || month.units) ? (
          <div className="admin-table-card">
            <table className="admin-table admin-table-cards">
              <thead>
                <tr>
                  <th>Delivery month</th>
                  <th>Overhead pool</th>
                  <th>Delivered units</th>
                  <th>Per unit</th>
                  <th>Unallocated</th>
                </tr>
              </thead>
              <tbody>
                {actualProfit.overheadMonths
                  .filter((month) => month.pool || month.units)
                  .map((month) => (
                    <tr key={month.month}>
                      <td data-label="Delivery month" className="admin-strong">
                        {month.month}
                      </td>
                      <td data-label="Overhead pool">{formatMoney(month.pool)}</td>
                      <td data-label="Delivered units">{month.units.toLocaleString("en-GB")}</td>
                      <td data-label="Per unit">{formatMoney(month.perUnit)}</td>
                      <td data-label="Unallocated">
                        {month.unallocated ? (
                          <Tag tone="warn">{formatMoney(month.unallocated)}</Tag>
                        ) : (
                          <span className="admin-muted">None</span>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        ) : null}

        <p className="admin-muted">
          Ledger trading profit is cash-based: it counts collections, cost of goods and expenses that actually moved.
          Actual profit is order-derived and uses what each customer paid. The two differ because of cash timing,
          unattributed delivery bills and expenses outside the period. Owner shares and distributions stay on trading
          profit.
        </p>
      </Panel>

      <Panel
        title="Retained profit and owners"
        description="Retained profit is cumulative trading profit minus distributions. It belongs to the holders, but it is not spendable cash: much of it may still be unsold stock."
        actions={<Users size={16} aria-hidden />}
      >
        <div className="admin-kpis compact">
          <div className="admin-kpi static">
            <span className="admin-kpi-label">Lifetime trading profit</span>
            <strong className="admin-kpi-value">{formatMoney(lifetimeProfit.tradingProfit)}</strong>
            <span className="admin-kpi-hint">All-time collections − cost of goods − expenses</span>
          </div>
          <div className="admin-kpi static">
            <span className="admin-kpi-label">Distributions paid</span>
            <strong className="admin-kpi-value">{formatMoney(lifetimeProfit.distributions)}</strong>
            <span className="admin-kpi-hint">Profit paid out to holders so far</span>
          </div>
          <div className="admin-kpi static" data-tone={lifetimeProfit.retainedProfit < 0 ? "bad" : undefined}>
            <span className="admin-kpi-label">Retained profit</span>
            <strong className="admin-kpi-value">{formatMoney(lifetimeProfit.retainedProfit)}</strong>
            <span className="admin-kpi-hint">Computed from the ledger, never posted</span>
          </div>
        </div>
        <p className="admin-muted">
          Holder amounts below use each holder&apos;s <strong>current</strong> profit share. A statement keeps the share
          that was in force at its period end, so a later share change never rewrites a past statement.
        </p>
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
  const opening = await listEntries({
    kinds: ["opening_balance", "opening_capital", "opening_stock"],
    limit: 200,
  });
  const openingBalances = opening.entries.filter((entry) => entry.kind === "opening_balance");
  const openingStock = opening.entries.filter((entry) => entry.kind === "opening_stock");
  const openingCapital = opening.entries.filter((entry) => entry.kind === "opening_capital");

  return (
    <Panel
      title="Opening position"
      description={`The rows written on the go-live date, ${day(goLive)}. Opening balances move cash; opening stock and opening capital are non-cash.`}
      actions={<TriangleAlert size={16} aria-hidden />}
    >
      {openingBalances.length || openingStock.length || openingCapital.length ? (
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
              {openingStock.map((entry) => (
                <tr key={entry.id}>
                  <td data-label="What">Opening stock</td>
                  <td data-label="Wallet">
                    <span className="admin-muted">No money moved</span>
                  </td>
                  <td data-label="Amount" className="admin-strong admin-nowrap">
                    {formatMoney(entry.amount)}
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
          Every wallet and the stock room started at zero. Later purchases and contributions can be recorded from this
          page and a holder&apos;s page.
        </EmptyState>
      )}
    </Panel>
  );
}

export const instant = false;
