"use client";
import { useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { LoaderCircle, Wrench } from "lucide-react";
import { correctOrderCost } from "@/lib/accounting/actions";
import { formatMoney } from "@/lib/money";
import { storeConfig } from "../../../store.config";

export type CostCorrection = {
  lineId: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  deliveredAt: string;
  productName: string;
  variantLabel: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  status: "delivered" | "returned";
  suggestedCost: number | null;
};

const currency = storeConfig.currency.symbol;

function CorrectionRow({ row }: { row: CostCorrection }) {
  const router = useRouter();
  const [cost, setCost] = useState(row.suggestedCost === null ? "" : String(row.suggestedCost));
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    start(async () => {
      const result = await correctOrderCost({
        lineId: row.lineId,
        costPrice: Number(cost),
        note: note || undefined,
      });
      if (result.ok) {
        toast.success(result.message);
        router.refresh();
      } else {
        toast.error(result.message);
      }
    });
  }

  return (
    <tr>
      <td data-label="Order" className="admin-nowrap">
        <Link className="admin-link" href={`/admin/orders/${row.orderId}`}>
          {row.orderNumber}
        </Link>
        <small className="admin-muted"> · {row.customerName}</small>
      </td>
      <td data-label="Delivered" className="admin-nowrap">
        {row.deliveredAt}
        {row.status === "returned" ? <small className="admin-muted"> · returned</small> : null}
      </td>
      <td data-label="Line">
        <strong>{row.productName}</strong>
        <small className="admin-muted"> · {row.variantLabel}</small>
      </td>
      <td data-label="Units">{row.quantity}</td>
      <td data-label="Sale" className="admin-nowrap">
        {formatMoney(row.lineTotal)}
      </td>
      <td data-label="Corrected cost">
        <form className="admin-inline" onSubmit={submit}>
          <span className="admin-input-affix">
            <em>{currency}</em>
            <input
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              required
              value={cost}
              aria-label={`Cost per unit for ${row.productName} ${row.variantLabel}`}
              onChange={(e) => setCost(e.target.value)}
              className="admin-input-narrow"
            />
          </span>
          <input
            value={note}
            maxLength={500}
            placeholder="Audit note (optional)"
            aria-label={`Correction note for ${row.productName}`}
            onChange={(e) => setNote(e.target.value)}
            className="admin-input-narrow"
          />
          <button type="submit" className="admin-btn sm" disabled={pending || cost === ""}>
            {pending ? <LoaderCircle size={14} className="admin-spin" /> : <Wrench size={14} />}
            Correct
          </button>
        </form>
        <small className="admin-hint">
          {row.suggestedCost === null
            ? "The option has no current cost either. Enter the real buying cost."
            : `Current option cost ${formatMoney(row.suggestedCost)} — change it if the sale used a different cost.`}
        </small>
      </td>
    </tr>
  );
}

export function CostCorrections({ rows }: { rows: CostCorrection[] }) {
  return (
    <div className="admin-table-card">
      <table className="admin-table admin-table-cards">
        <thead>
          <tr>
            <th>Order</th>
            <th>Delivered</th>
            <th>Line</th>
            <th>Units</th>
            <th>Sale</th>
            <th>Corrected cost</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <CorrectionRow key={row.lineId} row={row} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
