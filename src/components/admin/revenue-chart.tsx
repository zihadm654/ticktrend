import type { ReactNode } from "react";
import { TrendingDown, TrendingUp } from "lucide-react";
import { Panel } from "@/components/admin/ui";
import { formatDate } from "@/lib/admin/format";
import type { RevenueSeries } from "@/lib/admin/revenue";
import { formatMoney } from "@/lib/money";

/** Round an axis maximum up to 1, 2, 2.5 or 5 × 10ⁿ so gridlines land on clean values. */
function niceCeil(value: number) {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  return ([1, 2, 2.5, 5, 10].find((step) => step * power >= value) ?? 10) * power;
}

export function RevenuePanel({
  revenue,
  periodLabel,
  actions,
}: {
  revenue: RevenueSeries;
  periodLabel: string;
  actions?: ReactNode;
}) {
  const { unit, current, periodRevenue, change } = revenue;
  const monthly = unit === "month";
  const axisMax = niceCeil(Math.max(...current.map((bucket) => bucket.revenue)));
  const partialIndex = monthly ? current.length - 1 : -1;
  const monthYear = (date: Date) => formatDate(date, { month: "long", year: "numeric" });
  const tooltipDate = (date: Date) =>
    monthly
      ? monthYear(date)
      : formatDate(date, { weekday: "short", day: "numeric", month: "short" });
  const tableDate = (date: Date) => (monthly ? monthYear(date) : formatDate(date));

  return (
    <Panel
      className="admin-chart-panel"
      title="Revenue"
      description={`Confirmed orders onward, last ${periodLabel}`}
      actions={actions}
    >
      <div className="admin-hero-number">
        <strong>{formatMoney(periodRevenue)}</strong>
        {change !== null && (
          <span className="admin-delta" data-dir={change >= 0 ? "up" : "down"}>
            {change >= 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
            {Math.abs(Math.round(change * 100))}%
            <span className="admin-muted"> vs previous {periodLabel}</span>
          </span>
        )}
      </div>
      <div className="admin-chart" aria-hidden>
        <div className="admin-chart-grid">
          {[1, 0.5, 0].map((f) => (
            <span key={f}>
              <em>{f === 0 ? "0" : formatMoney(Math.round(axisMax * f))}</em>
            </span>
          ))}
        </div>
        <div className="admin-chart-bars">
          {current.map((bucket, index) => {
            const partial = index === partialIndex;
            return (
              <div
                key={index}
                className="admin-chart-col"
                tabIndex={0}
                data-edge={index < 3 ? "start" : index > current.length - 4 ? "end" : undefined}
              >
                <span
                  className="admin-chart-bar"
                  style={{ height: `${(bucket.revenue / axisMax) * 100}%` }}
                  data-zero={bucket.revenue === 0 || undefined}
                />
                <span className="admin-chart-tip">
                  <strong>{formatMoney(bucket.revenue)}</strong>
                  <span>
                    {bucket.orders} {bucket.orders === 1 ? "order" : "orders"} · {tooltipDate(bucket.date)}
                    {partial ? " (so far)" : ""}
                  </span>
                </span>
                <span className="admin-chart-x" data-odd={index % 2 === 1 || undefined}>
                  {formatDate(bucket.date, monthly ? { month: "short" } : { day: "numeric" })}
                </span>
              </div>
            );
          })}
        </div>
      </div>
      <table className="admin-sr-only">
        <caption>
          Revenue by {monthly ? "month" : "day"}, last {periodLabel}
        </caption>
        <thead>
          <tr>
            <th>{monthly ? "Month" : "Day"}</th>
            <th>Orders</th>
            <th>Revenue</th>
          </tr>
        </thead>
        <tbody>
          {current.map((bucket, index) => (
            <tr key={index}>
              <td>
                {tableDate(bucket.date)}
                {index === partialIndex ? " (so far)" : ""}
              </td>
              <td>{bucket.orders}</td>
              <td>{formatMoney(bucket.revenue)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}
