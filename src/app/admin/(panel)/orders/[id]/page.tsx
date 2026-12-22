import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { count, desc, eq, lte, and } from "drizzle-orm";
import {
  Ban,
  Check,
  CircleCheck,
  Info,
  MapPin,
  MessageCircle,
  Phone,
  RotateCcw,
  ShieldCheck,
  StickyNote,
  Truck,
} from "lucide-react";
import { db } from "@/db";
import { orders, orderEvents, type OrderStatus } from "@/db/schema";
import { requireAdmin } from "@/lib/admin/session";
import { formatMoney } from "@/lib/money";
import { isAccountingEnabled } from "@/lib/accounting/availability";
import { getOrderActualProfit } from "@/lib/accounting/margin-report";
import {
  ADMIN_TIME_ZONE,
  FULFILMENT_STEPS,
  PAYMENT_LABELS,
  STATUS_LABELS,
  formatDateTime,
  ordinal,
  timeAgo,
  whatsappHref,
} from "@/lib/admin/format";
import {
  CourierCostForm,
  OrderActions,
  TimelineComposer,
  VerifyPayment,
} from "@/components/admin/order-controls";
import { OrderReturns } from "@/components/admin/order-returns";
import { getOrderReturns, listReturnableLines } from "@/lib/orders/returns";
import { Avatar, PageHeader, Panel, StatusBadge, Tag } from "@/components/admin/ui";
import { storeConfig } from "../../../../../../store.config";
export default async function Order({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAdmin();
  const { id } = await params;
  const o = await db.query.orders.findFirst({
    where: eq(orders.id, id),
    with: { items: true, events: { orderBy: desc(orderEvents.createdAt) } },
  });
  if (!o) notFound();
  const [number] = await db
    .select({ count: count() })
    .from(orders)
    .where(
      and(
        eq(orders.customerId, o.customerId),
        lte(orders.createdAt, o.createdAt),
      ),
    );
  // Latest time each status was entered, for the progress rail.
  const reachedAt = new Map<OrderStatus, Date>();
  for (const e of [...o.events].reverse())
    if (e.type === "status_change" && e.toStatus) reachedAt.set(e.toStatus, e.createdAt);
  const terminal = o.status === "cancelled" || o.status === "returned";
  const branchFrom = terminal
    ? o.events.find((e) => e.toStatus === o.status)?.fromStatus ?? "pending"
    : o.status;
  const reachedIndex = FULFILMENT_STEPS.indexOf(branchFrom as (typeof FULFILMENT_STEPS)[number]);
  const zone = storeConfig.checkout.deliveryZones.find((z) => z.id === o.deliveryZoneId);
  const itemCount = o.items.reduce((sum, i) => sum + i.quantity, 0);
  const deliveredEvent = o.events.find(
    (event) => event.type === "status_change" && event.toStatus === "delivered",
  );
  const deliveredAt = deliveredEvent
    ? deliveredEvent.createdAt.toLocaleDateString("en-CA", { timeZone: ADMIN_TIME_ZONE })
    : null;
  const profitVisible = isAccountingEnabled() && (o.status === "delivered" || o.status === "returned");
  const actual = profitVisible
    ? await getOrderActualProfit({
        order: o,
        items: o.items,
        deliveredAt,
        returned: o.status === "returned",
      })
    : null;
  const actualLines = new Map(actual?.lines.map((line) => [line.id, line]) ?? []);
  const returnable = o.status === "shipped" || o.status === "delivered";
  const [returnLines, returns] = returnable
    ? await Promise.all([listReturnableLines(db, o.id), getOrderReturns(o.id)])
    : [[], []];
  const returnedByLine = new Map<string, number>();
  for (const entry of returns)
    for (const item of entry.items)
      returnedByLine.set(
        item.orderItemId,
        (returnedByLine.get(item.orderItemId) ?? 0) + item.quantity,
      );
  return (
    <>
      <PageHeader
        crumbs={[["Orders", "/admin/orders"]]}
        title={
          <span className="admin-title-row">
            {o.orderNumber}
            <StatusBadge status={o.status} />
          </span>
        }
        description={`Placed ${formatDateTime(o.createdAt)} · ${timeAgo(o.createdAt)} · ${itemCount} ${itemCount === 1 ? "item" : "items"}`}
        actions={<OrderActions order={o} />}
      />

      <ol className="admin-progress" aria-label="Fulfilment progress">
        {FULFILMENT_STEPS.map((step, i) => {
          const done = i <= reachedIndex;
          const skipped = terminal && i > reachedIndex;
          return (
            <li
              key={step}
              data-state={skipped ? "skipped" : done ? (i === reachedIndex && !terminal ? "current" : "done") : "todo"}
            >
              <span className="admin-progress-dot">{done && <Check size={12} strokeWidth={3} />}</span>
              <span className="admin-progress-label">
                {STATUS_LABELS[step]}
                <small>{reachedAt.get(step) ? formatDateTime(reachedAt.get(step)!) : skipped ? "Skipped" : "—"}</small>
              </span>
            </li>
          );
        })}
        {terminal && (
          <li data-state="terminal">
            <span className="admin-progress-dot">
              {o.status === "cancelled" ? <Ban size={12} strokeWidth={2.5} /> : <RotateCcw size={12} strokeWidth={2.5} />}
            </span>
            <span className="admin-progress-label">
              {STATUS_LABELS[o.status]}
              <small>{reachedAt.get(o.status) ? formatDateTime(reachedAt.get(o.status)!) : "—"}</small>
            </span>
          </li>
        )}
      </ol>

      <div className="admin-detail-grid">
        <div className="admin-stack">
          <Panel title="Items" description={`${itemCount} ${itemCount === 1 ? "unit" : "units"} across ${o.items.length} ${o.items.length === 1 ? "line" : "lines"}`}>
            <ul className="admin-lines">
              {o.items.map((i) => {
                const line = actualLines.get(i.id);
                return (
                  <li key={i.id}>
                    <span className="admin-thumb">
                      {i.imageUrl && (
                        <Image unoptimized width={64} height={64} src={i.imageUrl} alt={i.productName} />
                      )}
                    </span>
                    <span className="admin-line-name">
                      <small>{i.brandName}</small>
                      <strong>{i.productName}</strong>
                      <span>{i.variantLabel}</span>
                      {profitVisible ? (
                        <small className="admin-muted">
                          {i.costPrice === null
                            ? "Cost correction required"
                            : `${formatMoney(i.costPrice)} purchase cost per unit`}
                          {line
                            ? ` · ${line.soldUnits} sold${line.damagedUnits ? `, ${line.damagedUnits} damaged` : ""}`
                            : ""}
                          {line && line.productCost !== null
                            ? ` · ${formatMoney(line.courierShare)} courier · ${formatMoney(line.overheadShare)} overhead · ${formatMoney(line.actualProfit ?? 0)} actual profit`
                            : ""}
                        </small>
                      ) : null}
                    </span>
                    <span className="admin-line-qty">
                      {i.quantity} × {formatMoney(i.unitPrice)}
                      {returnedByLine.get(i.id) ? (
                        <small className="admin-muted"> · {returnedByLine.get(i.id)} returned</small>
                      ) : null}
                    </span>
                    <strong className="admin-line-total">{formatMoney(i.lineTotal)}</strong>
                  </li>
                );
              })}
            </ul>
            <dl className="admin-totals">
              <div>
                <dt>Subtotal</dt>
                <dd>{formatMoney(o.subtotal)}</dd>
              </div>
              <div>
                <dt>Delivery{zone ? ` · ${zone.label}` : ""}</dt>
                <dd>{o.deliveryFee ? formatMoney(o.deliveryFee) : "Free"}</dd>
              </div>
              {o.discount > 0 && (
                <div>
                  <dt>{o.couponCode ? `Coupon · ${o.couponCode}` : "Discount"}</dt>
                  <dd>−{formatMoney(o.discount)}</dd>
                </div>
              )}
              <div className="grand">
                <dt>Total</dt>
                <dd>{formatMoney(o.total)}</dd>
              </div>
            </dl>
            {actual ? (
              <>
                <dl className="admin-totals">
                  <div>
                    <dt>Units</dt>
                    <dd>
                      {actual.soldUnits} sold
                      {actual.returnedUnits
                        ? ` · ${actual.returnedUnits} returned (${actual.restockedUnits} restocked, ${actual.damagedUnits} damaged)`
                        : ""}
                    </dd>
                  </div>
                  <div>
                    <dt>Paid by customer</dt>
                    <dd>{formatMoney(actual.revenue)}</dd>
                  </div>
                  <div>
                    <dt>Product sales after discount</dt>
                    <dd>{formatMoney(actual.productSales)}</dd>
                  </div>
                  <div>
                    <dt>Purchase cost</dt>
                    <dd>{actual.productCost === null ? "Correction required" : formatMoney(actual.productCost)}</dd>
                  </div>
                  <div>
                    <dt>Delivery fee kept</dt>
                    <dd>{formatMoney(actual.deliveryFee)}</dd>
                  </div>
                  <div>
                    <dt>Courier cost paid</dt>
                    <dd>{formatMoney(actual.courierCost)}</dd>
                  </div>
                  <div>
                    <dt>Overhead share</dt>
                    <dd>{formatMoney(actual.overhead)}</dd>
                  </div>
                  <div className="grand">
                    <dt>Actual profit</dt>
                    <dd>{actual.actualProfit === null ? "Correction required" : formatMoney(actual.actualProfit)}</dd>
                  </div>
                </dl>
                <p className="admin-muted">
                  Actual profit uses what the customer kept paying, the frozen cost of units the shop no longer owns,
                  this order&apos;s courier cost and its share of the delivery month&apos;s overhead. Overhead is
                  spread over sold units only. The ledger&apos;s trading profit and owner shares are unchanged.
                </p>
                {actual.correctionNeeded ? (
                  <div className="admin-callout" data-tone="warn">
                    <p>
                      This delivered order has a line with no frozen cost, so actual profit cannot be calculated.
                      Correct the line before relying on the figure.{" "}
                      <Link href="/admin/books#cost-corrections">Open cost corrections</Link>.
                    </p>
                  </div>
                ) : null}
                {actual.fullyReturned ? (
                  <div className="admin-callout" data-tone="info">
                    <p>
                      Every unit came back{actual.restockedUnits === actual.returnedUnits
                        ? " and returned to stock"
                        : ` (${actual.damagedUnits} damaged, ${actual.restockedUnits} restocked)`}
                      . The sale and restocked cost cancel, but the courier bill
                      {actual.damagedUnits > 0 ? " and damaged cost" : ""} remain, so actual profit is negative.
                    </p>
                  </div>
                ) : actual.returnedUnits > 0 ? (
                  <div className="admin-callout" data-tone="info">
                    <p>
                      {actual.returnedUnits} of {actual.totalUnits} units came back
                      {actual.damagedUnits > 0 ? `, ${actual.damagedUnits} of them damaged` : ""}. Only the sold units
                      keep their sales and overhead; the order keeps its courier cost.
                    </p>
                  </div>
                ) : null}
              </>
            ) : (
              <p className="admin-muted">
                {o.status === "pending"
                  ? "Cost freezes when this order is confirmed, so actual profit is not known yet."
                  : "Cancelled order — actual profit is not recognised."}
              </p>
            )}
          </Panel>

          {returnable ? (
            <Panel
              title="Returns"
              description="Record the units that came back. Restocked units return to stock; damaged units stay out and keep their cost."
              actions={<Tag tone="info">Line-level</Tag>}
            >
              <OrderReturns
                orderId={o.id}
                today={new Date().toLocaleDateString("en-CA", { timeZone: ADMIN_TIME_ZONE })}
                lines={returnLines}
                returns={returns}
              />
            </Panel>
          ) : null}

          <Panel title="Timeline" description="Status changes, calls and notes, newest first">
            <TimelineComposer order={o} />
            <ol className="admin-timeline">
              {o.events.map((e) => {
                const Icon =
                  e.type === "call_logged"
                    ? Phone
                    : e.type === "note"
                      ? StickyNote
                      : e.type === "system"
                        ? Info
                        : e.toStatus === "shipped"
                          ? Truck
                          : e.toStatus === "cancelled"
                            ? Ban
                            : e.toStatus === "returned"
                              ? RotateCcw
                              : CircleCheck;
                return (
                  <li key={e.id} data-type={e.type} data-status={e.toStatus ?? undefined}>
                    <span className="admin-timeline-icon">
                      <Icon size={14} />
                    </span>
                    <div className="admin-timeline-body">
                      <div className="admin-timeline-head">
                        <strong>
                          {e.type === "status_change" && e.toStatus
                            ? e.fromStatus
                              ? `${STATUS_LABELS[e.fromStatus]} → ${STATUS_LABELS[e.toStatus]}`
                              : `Order placed`
                            : e.type === "call_logged"
                              ? "Call logged"
                              : e.type === "note"
                                ? "Note"
                                : "System"}
                        </strong>
                        <time dateTime={e.createdAt.toISOString()} title={formatDateTime(e.createdAt)}>
                          {formatDateTime(e.createdAt)}
                        </time>
                      </div>
                      {e.message && <p>{e.message}</p>}
                      <small>{e.actor === "system" ? "System" : "Team member"}</small>
                    </div>
                  </li>
                );
              })}
            </ol>
          </Panel>
        </div>

        <div className="admin-stack">
          <Panel title="Customer">
            <div className="admin-customer">
              <Avatar name={o.customerName} size="lg" />
              <div>
                <Link href={`/admin/customers?id=${o.customerId}`} className="admin-strong admin-link">
                  {o.customerName}
                </Link>
                <small>{ordinal(number.count)} order from this customer</small>
              </div>
            </div>
            <div className="admin-contact">
              <a className="admin-btn primary" href={`tel:${o.customerPhone}`}>
                <Phone size={16} /> Call
              </a>
              <a className="admin-btn" href={whatsappHref(o.customerPhone)} target="_blank" rel="noreferrer">
                <MessageCircle size={16} /> WhatsApp
              </a>
            </div>
            <dl className="admin-meta">
              <div>
                <dt>Phone</dt>
                <dd className="admin-mono">{o.customerPhone}</dd>
              </div>
              {o.customerEmail && (
                <div>
                  <dt>Email</dt>
                  <dd>{o.customerEmail}</dd>
                </div>
              )}
              <div>
                <dt>
                  <MapPin size={13} /> Ship to
                </dt>
                <dd>
                  {[o.shippingAddress.line1, o.shippingAddress.line2, o.shippingAddress.area, o.shippingAddress.city]
                    .filter(Boolean)
                    .join(", ")}
                  <small>{zone ? `${zone.label} · ${zone.etaDays}` : o.deliveryZoneId}</small>
                </dd>
              </div>
            </dl>
            {o.customerNote && (
              <blockquote className="admin-note">
                <small>Customer note</small>
                {o.customerNote}
              </blockquote>
            )}
          </Panel>

          <Panel title="Payment">
            <dl className="admin-meta">
              <div>
                <dt>Method</dt>
                <dd>{PAYMENT_LABELS[o.paymentMethod] ?? o.paymentMethod}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>
                  {o.paymentVerified ? (
                    <Tag tone="good">
                      <ShieldCheck size={12} /> Verified
                    </Tag>
                  ) : o.paymentMethod === "cod" ? (
                    <Tag>Collect on delivery</Tag>
                  ) : (
                    <Tag tone="warn">Awaiting verification</Tag>
                  )}
                </dd>
              </div>
              {o.paymentTxnId && (
                <div>
                  <dt>Transaction ID</dt>
                  <dd className="admin-mono">{o.paymentTxnId}</dd>
                </div>
              )}
              <div>
                <dt>Amount</dt>
                <dd className="admin-strong">{formatMoney(o.total)}</dd>
              </div>
            </dl>
            {!o.paymentVerified && <VerifyPayment order={o} />}
          </Panel>

          <Panel
            title="Delivery cost"
            description="The shop's own courier cost, used to calculate actual profit. It never changes the customer's total."
          >
            <CourierCostForm order={o} />
          </Panel>

          {(o.courierName || o.cancelledReason) && (
            <Panel title={o.cancelledReason ? "Cancellation" : "Shipment"}>
              <dl className="admin-meta">
                {o.courierName && (
                  <>
                    <div>
                      <dt>Courier</dt>
                      <dd>{o.courierName}</dd>
                    </div>
                    <div>
                      <dt>Tracking ID</dt>
                      <dd className="admin-mono">{o.trackingId}</dd>
                    </div>
                  </>
                )}
                {o.cancelledReason && (
                  <div>
                    <dt>Reason</dt>
                    <dd>{o.cancelledReason}</dd>
                  </div>
                )}
              </dl>
            </Panel>
          )}
        </div>
      </div>
    </>
  );
}

export const instant = false;
