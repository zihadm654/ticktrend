"use client";
import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { LoaderCircle, RotateCcw } from "lucide-react";
import { recordReturn } from "@/lib/admin/actions";
import type { ActionResult } from "@/lib/admin/schema";
import type { OrderReturnView, RemainingReturnLine } from "@/lib/orders/returns";
import { formatDate } from "@/lib/admin/format";
import { FieldError } from "./fields";

type Draft = { quantity: string; restocked: string };

export function OrderReturns({
  orderId,
  today,
  lines,
  returns,
}: {
  orderId: string;
  today: string;
  lines: RemainingReturnLine[];
  returns: OrderReturnView[];
}) {
  const router = useRouter();
  const [date, setDate] = useState(today);
  const [reason, setReason] = useState("");
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [result, setResult] = useState<ActionResult>();
  const [pending, start] = useTransition();
  const errors = result?.ok === false ? (result.errors ?? {}) : {};
  const open = lines.filter((line) => line.remaining > 0);
  const chosen = open
    .map((line) => ({
      orderItemId: line.orderItemId,
      quantity: Math.max(0, Math.trunc(Number(drafts[line.orderItemId]?.quantity || 0))),
      restockedQuantity: Math.max(0, Math.trunc(Number(drafts[line.orderItemId]?.restocked || 0))),
    }))
    .filter((line) => line.quantity > 0);
  const units = chosen.reduce((total, line) => total + line.quantity, 0);
  const restocked = chosen.reduce((total, line) => total + line.restockedQuantity, 0);

  function setQuantity(line: RemainingReturnLine, value: string) {
    const quantity = Math.max(0, Math.min(line.remaining, Math.trunc(Number(value || 0))));
    setDrafts((current) => ({
      ...current,
      [line.orderItemId]: {
        quantity: String(quantity),
        // Assume an undamaged return until the admin says otherwise.
        restocked: String(quantity),
      },
    }));
  }

  function setRestocked(line: RemainingReturnLine, value: string) {
    const current = Number(drafts[line.orderItemId]?.quantity || 0);
    const restockedQuantity = Math.max(0, Math.min(current, Math.trunc(Number(value || 0))));
    setDrafts((currentDrafts) => ({
      ...currentDrafts,
      [line.orderItemId]: {
        quantity: String(current),
        restocked: String(restockedQuantity),
      },
    }));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    start(async () => {
      const response = await recordReturn(orderId, {
        occurredAt: date,
        reason: reason.trim() || undefined,
        lines: chosen,
      });
      setResult(response);
      if (response.ok) {
        toast.success(response.message);
        setDrafts({});
        setReason("");
        router.refresh();
      } else toast.error(response.message);
    });
  }

  return (
    <>
      {returns.length ? (
        <div className="admin-table-card">
          <table className="admin-table admin-table-cards">
            <thead>
              <tr>
                <th>Date</th>
                <th>Line</th>
                <th>Returned</th>
                <th>Restocked</th>
                <th>Reason</th>
              </tr>
            </thead>
            <tbody>
              {returns.flatMap((entry) =>
                entry.items.map((item) => (
                  <tr key={item.id}>
                    <td data-label="Date">{formatDate(new Date(`${entry.occurredAt}T00:00:00`))}</td>
                    <td data-label="Line">
                      {item.productName}
                      <small className="admin-muted"> · {item.variantLabel}</small>
                    </td>
                    <td data-label="Returned">{item.quantity}</td>
                    <td data-label="Restocked">
                      {item.restockedQuantity}
                      {item.quantity > item.restockedQuantity ? (
                        <small className="admin-muted"> · {item.quantity - item.restockedQuantity} damaged</small>
                      ) : null}
                    </td>
                    <td data-label="Reason">{entry.reason ?? "—"}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      ) : null}

      {open.length ? (
        <form className="admin-form" onSubmit={submit} noValidate>
          <div className="admin-form-grid">
            <label className="admin-field">
              <span>Return date</span>
              <input
                type="date"
                value={date}
                aria-invalid={Boolean(errors.occurredAt)}
                onChange={(event) => setDate(event.target.value)}
              />
              {errors.occurredAt ? <FieldError error={errors.occurredAt} /> : null}
            </label>
            <label className="admin-field">
              <span>
                Reason <em>optional</em>
              </span>
              <input
                type="text"
                maxLength={500}
                value={reason}
                placeholder="Customer changed their mind, damaged in transit…"
                onChange={(event) => setReason(event.target.value)}
              />
              {errors.reason ? <FieldError error={errors.reason} /> : null}
            </label>
          </div>

          <div className="admin-table-card">
            <table className="admin-table admin-table-cards">
              <thead>
                <tr>
                  <th>Line</th>
                  <th>Left</th>
                  <th>Returned</th>
                  <th>Restocked</th>
                </tr>
              </thead>
              <tbody>
                {open.map((line) => {
                  const draft = drafts[line.orderItemId];
                  const quantity = Number(draft?.quantity || 0);
                  const restockedQuantity = Number(draft?.restocked || 0);
                  return (
                    <tr key={line.orderItemId}>
                      <td data-label="Line">
                        <strong>{line.productName}</strong>
                        <small className="admin-muted"> · {line.variantLabel}</small>
                      </td>
                      <td data-label="Left">{line.remaining}</td>
                      <td data-label="Returned">
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={line.remaining}
                          step={1}
                          value={draft?.quantity ?? ""}
                          placeholder="0"
                          aria-label={`Returned units of ${line.productName}`}
                          onChange={(event) => setQuantity(line, event.target.value)}
                        />
                      </td>
                      <td data-label="Restocked">
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={quantity}
                          step={1}
                          value={draft?.restocked ?? ""}
                          placeholder="0"
                          disabled={quantity === 0}
                          aria-label={`Restocked units of ${line.productName}`}
                          onChange={(event) => setRestocked(line, event.target.value)}
                        />
                        {quantity > restockedQuantity ? (
                          <small className="admin-muted"> {quantity - restockedQuantity} stays a cost</small>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="admin-form-foot">
            <span className="admin-muted">
              {units
                ? `${units} ${units === 1 ? "unit" : "units"} back, ${restocked} restocked. Product sales are refunded; damaged units keep their cost.`
                : "Enter how many units came back."}
            </span>
            <button className="admin-btn sm" disabled={pending || !chosen.length}>
              {pending ? <LoaderCircle size={14} className="admin-spin" /> : <RotateCcw size={14} />} Record return
            </button>
          </div>
          {result?.ok === false && !result.errors ? <FieldError error={result.message} /> : null}
          <p className="admin-muted">
            A full return adds the delivery charge back to the refund. Restocked units return to stock; damaged units
            stay out and their cost stays with the shop.
          </p>
        </form>
      ) : (
        <p className="admin-muted">Every unit on this order has been returned.</p>
      )}
    </>
  );
}
