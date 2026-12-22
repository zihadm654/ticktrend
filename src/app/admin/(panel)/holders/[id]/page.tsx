import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { asc } from "drizzle-orm";
import { ArrowLeft, HandCoins, ReceiptText } from "lucide-react";
import { db } from "@/db";
import { moneyAccounts } from "@/db/schema";
import { requireAdmin } from "@/lib/admin/session";
import { EmptyState, PageHeader, Panel, Tag } from "@/components/admin/ui";
import { HolderMovementForm } from "@/components/admin/holder-manager";
import { isAccountingEnabled } from "@/lib/accounting/availability";
import { getHolderPosition, listEntries } from "@/lib/accounting/ledger";
import { getGoLiveDate } from "@/lib/accounting/settings";
import { ledgerIdSchema } from "@/lib/accounting/schema";
import { KIND_LABELS, signedAmount } from "@/lib/accounting/kinds";
import { ADMIN_TIME_ZONE, formatDate } from "@/lib/admin/format";
import { formatMoney } from "@/lib/money";

export const metadata = { title: "Holder statement" };

export default async function HolderPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  if (!isAccountingEnabled()) notFound();
  if (!(await getGoLiveDate())) redirect("/admin/books");
  const { id } = await params;
  if (!ledgerIdSchema.safeParse(id).success) notFound();
  const [position, entries, accounts] = await Promise.all([
    getHolderPosition(id),
    listEntries({ holderId: id, limit: 100 }),
    db
      .select({ id: moneyAccounts.id, name: moneyAccounts.name, kind: moneyAccounts.kind, isActive: moneyAccounts.isActive })
      .from(moneyAccounts)
      .orderBy(asc(moneyAccounts.kind), asc(moneyAccounts.name)),
  ]);
  if (!position) notFound();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: ADMIN_TIME_ZONE });
  const { holder } = position;
  const sharePct = (holder.profitShareBp / 100).toLocaleString("en-GB", { maximumFractionDigits: 2 });

  return (
    <>
      <PageHeader
        crumbs={[["Holders", "/admin/holders"]]}
        title={
          <span className="admin-title-row">
            {holder.name}
            {holder.isActive ? <Tag tone="good">Active</Tag> : <Tag tone="neutral">Switched off</Tag>}
          </span>
        }
        description={`Owns ${(holder.ownershipBp / 100).toLocaleString("en-GB", { maximumFractionDigits: 2 })}% · ${sharePct}% of profit · statement only, no login.`}
        actions={
          <span className="admin-inline">
            <Link className="admin-btn" href={`/admin/holders/${holder.id}/statement`}>
              <ReceiptText size={15} /> Statement
            </Link>
            <Link className="admin-btn ghost" href="/admin/holders#distribution">
              <HandCoins size={15} /> Pay distribution
            </Link>
            <Link className="admin-btn ghost" href="/admin/holders">
              <ArrowLeft size={15} /> All holders
            </Link>
          </span>
        }
      />

      <div className="admin-kpis compact">
        {[
          ["Capital", formatMoney(position.capital)],
          ["Contributions", formatMoney(position.contributions)],
          ["Drawings", formatMoney(position.drawings)],
          ["Distributions", formatMoney(position.distributions)],
          [`${sharePct}% of retained profit`, formatMoney(position.profitShareOfRetained)],
        ].map(([label, value]) => (
          <div key={label} className="admin-kpi static">
            <span className="admin-kpi-label">{label}</span>
            <strong className="admin-kpi-value">{value}</strong>
          </div>
        ))}
      </div>

      <div className="admin-detail-grid">
        <Panel title="Position" description="Drawings and distributions are kept apart. Retained profit is computed, never paid by this figure.">
          <dl className="admin-config">
            <div>
              <dt>Opening capital</dt>
              <dd>{formatMoney(position.openingContribution)}</dd>
            </div>
            <div>
              <dt>Contributions after go-live</dt>
              <dd>{formatMoney(position.contributions - position.openingContribution)}</dd>
            </div>
            <div>
              <dt>Drawings</dt>
              <dd>{formatMoney(position.drawings)}</dd>
            </div>
            <div>
              <dt>Profit distributions</dt>
              <dd>{formatMoney(position.distributions)}</dd>
            </div>
            <div>
              <dt>Closing capital</dt>
              <dd>
                <strong>{formatMoney(position.capital)}</strong>
              </dd>
            </div>
            <div>
              <dt>Share of retained profit ({sharePct}%)</dt>
              <dd>
                {formatMoney(position.profitShareOfRetained)} <Tag tone="info">Computed</Tag>
              </dd>
            </div>
            <div>
              <dt>Shop retained profit</dt>
              <dd>{formatMoney(position.retainedProfit)}</dd>
            </div>
          </dl>
        </Panel>

        <Panel title="Record a capital movement" description="Capital in or a drawing out. Neither changes trading profit.">
          <HolderMovementForm holderId={holder.id} accounts={accounts} today={today} />
        </Panel>
      </div>

      <Panel title="Holder entries" description="Every movement that names this holder, newest first." actions={<ReceiptText size={16} aria-hidden />}>
        <div className="admin-table-card">
          {entries.entries.length ? (
            <table className="admin-table admin-table-cards">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Kind</th>
                  <th>Wallet</th>
                  <th>Note</th>
                  <th>Amount</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {entries.entries.map((entry) => (
                  <tr key={entry.id}>
                    <td data-label="Date" className="admin-nowrap">
                      {formatDate(new Date(`${entry.occurredAt}T00:00:00`))}
                    </td>
                    <td data-label="Kind">{KIND_LABELS[entry.kind]}</td>
                    <td data-label="Wallet">{entry.moneyAccountName ?? "Unknown"}</td>
                    <td data-label="Note">{entry.note ?? "—"}</td>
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
                ))}
              </tbody>
            </table>
          ) : (
            <EmptyState icon={<HandCoins size={22} />} title="No movements yet">
              Record capital in or a drawing above. Profit shares are shown separately and are never posted as capital.
            </EmptyState>
          )}
        </div>
      </Panel>
    </>
  );
}

export const instant = false;
