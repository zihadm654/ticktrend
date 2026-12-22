import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, desc } from "drizzle-orm";
import { HandCoins, Users } from "lucide-react";
import { db } from "@/db";
import { capitalHolders, moneyAccounts } from "@/db/schema";
import { requireAdmin } from "@/lib/admin/session";
import { PageHeader, Panel, Tag } from "@/components/admin/ui";
import { DistributionForm, HolderEditor } from "@/components/admin/holder-manager";
import { isAccountingEnabled } from "@/lib/accounting/availability";
import { getRetainedProfit } from "@/lib/accounting/ledger";
import { getGoLiveDate } from "@/lib/accounting/settings";
import { ADMIN_TIME_ZONE, formatDate } from "@/lib/admin/format";

export const metadata = { title: "Holders" };

const pct = (bp: number) => `${(bp / 100).toLocaleString("en-GB", { maximumFractionDigits: 2 })}%`;

export default async function HoldersPage() {
  await requireAdmin();
  if (!isAccountingEnabled()) notFound();
  const goLive = await getGoLiveDate();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: ADMIN_TIME_ZONE });

  const [holders, accounts, availableProfit] = await Promise.all([
    db.select().from(capitalHolders).orderBy(desc(capitalHolders.isActive), asc(capitalHolders.name)),
    db
      .select({ id: moneyAccounts.id, name: moneyAccounts.name, kind: moneyAccounts.kind, isActive: moneyAccounts.isActive })
      .from(moneyAccounts)
      .orderBy(asc(moneyAccounts.kind), asc(moneyAccounts.name)),
    getRetainedProfit(),
  ]);
  const active = holders.filter((holder) => holder.isActive);
  const ownershipTotal = active.reduce((sum, holder) => sum + holder.ownershipBp, 0);
  const profitTotal = active.reduce((sum, holder) => sum + holder.profitShareBp, 0);

  return (
    <>
      <PageHeader
        title="Holders"
        description="Who owns the shop, what each put in and takes out, and how profit is shared. Ownership must total 100%."
        actions={
          <span className="admin-inline">
            {goLive ? (
              <Tag tone="info">Books since {formatDate(new Date(`${goLive}T00:00:00`))}</Tag>
            ) : (
              <Tag tone="warn">Books not started</Tag>
            )}
            <Link className="admin-btn" href={goLive ? "/admin/expenses" : "/admin/books"}>
              <HandCoins size={15} /> {goLive ? "Expenses" : "Start the books"}
            </Link>
          </span>
        }
      />

      <div className="admin-kpis compact">
        {[
          ["Active holders", String(active.length)],
          ["Ownership", pct(ownershipTotal)],
          ["Profit share", pct(profitTotal)],
          ["Everyone", String(holders.length)],
        ].map(([label, value]) => (
          <div key={label} className="admin-kpi static">
            <span className="admin-kpi-label">{label}</span>
            <strong className="admin-kpi-value">{value}</strong>
          </div>
        ))}
      </div>

      <Panel
        title="Owners and shares"
        description="Add a holder switched off, then move shares between owners in one save. A save is refused unless active ownership totals 100%."
        actions={<Users size={16} aria-hidden />}
      >
        <HolderEditor
          statementsEnabled={Boolean(goLive)}
          key={holders.map((holder) => `${holder.id}:${holder.updatedAt.toISOString()}`).join("|")}
          holders={holders.map((holder) => ({
            id: holder.id,
            name: holder.name,
            ownershipBp: holder.ownershipBp,
            profitShareBp: holder.profitShareBp,
            note: holder.note ?? "",
            isActive: holder.isActive,
          }))}
        />
      </Panel>

      {goLive ? (
        <Panel
          id="distribution"
          title="Pay a profit distribution"
          description="One event, split by profit share. Parts are editable, but must add up to the total before saving."
        >
          <DistributionForm
            holders={active.map((holder) => ({
              id: holder.id,
              name: holder.name,
              profitShareBp: holder.profitShareBp,
            }))}
            accounts={accounts}
            today={today}
            availableProfit={availableProfit}
          />
        </Panel>
      ) : (
        <Panel
          id="distribution"
          title="Pay a profit distribution"
          description="Distributions are money movements in the ledger, so they wait for the books to begin."
          actions={<Tag tone="warn">Not yet</Tag>}
        >
          <div className="admin-callout" data-tone="warn">
            <p>
              Set the go-live date and opening position first. Then this page can record capital, drawings and
              distributions. <Link href="/admin/books">Start the books</Link>.
            </p>
          </div>
        </Panel>
      )}
    </>
  );
}

export const instant = false;
