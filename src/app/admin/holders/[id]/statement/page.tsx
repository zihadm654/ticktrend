import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireAdmin } from "@/lib/admin/session";
import { EmptyState, PageHeader, Panel, Tag } from "@/components/admin/ui";
import { PrintButton } from "@/components/admin/print-button";
import { isAccountingEnabled } from "@/lib/accounting/availability";
import { getHolderStatement } from "@/lib/accounting/ledger";
import { statementPeriod } from "@/lib/accounting/period";
import { getGoLiveDate } from "@/lib/accounting/settings";
import { ledgerIdSchema } from "@/lib/accounting/schema";
import { KIND_LABELS, signedAmount } from "@/lib/accounting/kinds";
import { ADMIN_TIME_ZONE, formatDate } from "@/lib/admin/format";
import { formatMoney } from "@/lib/money";
import { storeConfig } from "../../../../../../store.config";

export const metadata = { title: "Holder statement" };

const pct = (bp: number) => `${(bp / 100).toLocaleString("en-GB", { maximumFractionDigits: 2 })}%`;
const day = (date: string) => formatDate(new Date(`${date}T00:00:00`));

export default async function HolderStatementPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  await requireAdmin();
  if (!isAccountingEnabled()) notFound();
  const goLive = await getGoLiveDate();
  if (!goLive) redirect("/admin/books");

  const { id } = await params;
  if (!ledgerIdSchema.safeParse(id).success) notFound();
  const query = await searchParams;
  const period = statementPeriod(query.from, query.to, goLive);
  const statement = await getHolderStatement(id, period);
  if (!statement) notFound();

  const { holder } = statement;
  const generated = new Date().toLocaleDateString("en-CA", { timeZone: ADMIN_TIME_ZONE });

  return (
    <main className="admin-statement" id="main">
      <PageHeader
        title="Holder statement"
        description={
          <>
            <strong>{storeConfig.store.name}</strong> · {holder.name} · Period {day(period.from)} – {day(period.to)} ·
            Books began {day(goLive)}
          </>
        }
        actions={
          <span className="admin-inline">
            <PrintButton />
            <Link className="admin-btn ghost" href={`/admin/holders/${holder.id}`} data-print-hide>
              <ArrowLeft size={15} /> Back to holder
            </Link>
          </span>
        }
      />

      <Panel
        title="Ownership and capital"
        description="Ownership is the share of the business; profit share is the split of distributions. They can differ."
      >
        <dl className="admin-config">
          <div>
            <dt>Holder</dt>
            <dd>
              <strong>{holder.name}</strong>
              {holder.isActive ? <Tag tone="good">Active</Tag> : <Tag tone="neutral">Switched off</Tag>}
            </dd>
          </div>
          <div>
            <dt>Ownership share</dt>
            <dd>{pct(holder.ownershipBp)}</dd>
          </div>
          <div>
            <dt>Profit share at {day(period.to)}</dt>
            <dd>
              {pct(statement.profitShareBp)}
              <br />
              <small className="admin-muted">
                {statement.profitShareEffectiveFrom
                  ? `In force from ${day(statement.profitShareEffectiveFrom)}.`
                  : "No dated history; the holder's current share applies."}
              </small>
            </dd>
          </div>
          <div>
            <dt>Opening capital</dt>
            <dd>
              {formatMoney(statement.openingCapital)}
              <br />
              <small className="admin-muted">Capital brought forward at the start of this statement.</small>
            </dd>
          </div>
          <div>
            <dt>Contributions</dt>
            <dd>{formatMoney(statement.contributions)}</dd>
          </div>
          <div>
            <dt>Drawings</dt>
            <dd>{formatMoney(statement.drawings)}</dd>
          </div>
          <div>
            <dt>Profit distributions</dt>
            <dd>{formatMoney(statement.distributions)}</dd>
          </div>
          <div>
            <dt>Closing capital</dt>
            <dd>
              <strong>{formatMoney(statement.closingCapital)}</strong>
              <br />
              <small className="admin-muted">Opening + contributions − drawings − distributions.</small>
            </dd>
          </div>
        </dl>
      </Panel>

      <Panel
        title="Share of retained profit"
        description="Retained profit is what the shop has kept after distributions. This share is computed from it, not paid by this statement."
      >
        <dl className="admin-config">
          <div>
            <dt>Retained profit to {day(period.to)}</dt>
            <dd>{formatMoney(statement.retainedProfit)}</dd>
          </div>
          <div>
            <dt>Your share ({pct(statement.profitShareBp)})</dt>
            <dd>
              <strong>{formatMoney(statement.profitShareOfRetained)}</strong> <Tag tone="info">Computed</Tag>
            </dd>
          </div>
        </dl>
        {statement.profitShareBp !== holder.profitShareBp ? (
          <div className="admin-callout" data-tone="info">
            <p>
              This statement uses the {pct(statement.profitShareBp)} share in force on {day(period.to)}. Today&apos;s
              share is {pct(holder.profitShareBp)}, so a newer statement will produce a different figure. A later change
              never rewrites this one.
            </p>
          </div>
        ) : null}
        <div className="admin-callout" data-tone="info">
          <p>
            This is not a payment. A distribution is a cash movement and reduces retained profit; it is shown separately
            above so drawings and profit taken out are never confused.
          </p>
        </div>
      </Panel>

      <Panel title="Capital movements in this period" description="Every movement that names this holder, newest first.">
        <div className="admin-table-card">
          {statement.movements.length ? (
            <table className="admin-table admin-table-cards">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Movement</th>
                  <th>Wallet</th>
                  <th>Note</th>
                  <th>Amount</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {statement.movements.map((entry) => (
                  <tr key={entry.id}>
                    <td data-label="Date" className="admin-nowrap">
                      {day(entry.occurredAt)}
                    </td>
                    <td data-label="Movement">{KIND_LABELS[entry.kind]}</td>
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
            <EmptyState title="No capital movements in this period">
              The opening capital and closing position above still apply.
            </EmptyState>
          )}
        </div>
      </Panel>

      <p className="admin-statement-foot">
        Prepared for {holder.name} · {storeConfig.store.name} · Generated {day(generated)}. Figures come from the shop&apos;s
        immutable ledger; corrected entries stay visible with their reversals.
      </p>
    </main>
  );
}

export const instant = false;
