"use client";
import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { LoaderCircle, PackagePlus } from "lucide-react";
import { createStockPurchase } from "@/lib/accounting/actions";
import { ACCOUNT_KIND_LABELS } from "@/lib/accounting/kinds";
import type { ActionResult } from "@/lib/admin/schema";
import { FieldError } from "./fields";
import { storeConfig } from "../../../store.config";

export type StockPurchaseAccount = {
  id: string;
  name: string;
  kind: keyof typeof ACCOUNT_KIND_LABELS;
  isActive: boolean;
};

export function StockPurchaseForm({
  accounts,
  today,
}: {
  accounts: StockPurchaseAccount[];
  today: string;
}) {
  const router = useRouter();
  const active = accounts.filter((account) => account.isActive);
  const [date, setDate] = useState(today);
  const [accountId, setAccountId] = useState(active[0]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [result, setResult] = useState<ActionResult>();
  const [pending, start] = useTransition();
  const errors = result?.ok === false ? (result.errors ?? {}) : {};

  function submit(event: FormEvent) {
    event.preventDefault();
    start(async () => {
      const response = await createStockPurchase({
        occurredAt: date,
        moneyAccountId: accountId,
        amount: Math.trunc(Number(amount || 0)),
        note: note.trim() || undefined,
      });
      setResult(response);
      if (response.ok) {
        toast.success(response.message);
        setAmount("");
        setNote("");
        router.refresh();
      } else toast.error(response.message);
    });
  }

  if (!active.length)
    return <p className="admin-muted">Add an active wallet before recording a stock purchase.</p>;

  return (
    <form className="admin-form" onSubmit={submit} noValidate>
      <div className="admin-form-grid">
        <label className="admin-field">
          <span>Date paid</span>
          <input
            type="date"
            value={date}
            aria-invalid={Boolean(errors.occurredAt)}
            onChange={(event) => setDate(event.target.value)}
          />
          {errors.occurredAt ? <FieldError error={errors.occurredAt} /> : null}
        </label>
        <label className="admin-field">
          <span>Paid from</span>
          <select
            value={accountId}
            aria-invalid={Boolean(errors.moneyAccountId)}
            onChange={(event) => setAccountId(event.target.value)}
          >
            {active.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name} · {ACCOUNT_KIND_LABELS[account.kind]}
              </option>
            ))}
          </select>
          {errors.moneyAccountId ? <FieldError error={errors.moneyAccountId} /> : null}
        </label>
      </div>
      <label className="admin-field">
        <span>Amount paid to the supplier</span>
        <span className="admin-input-affix">
          <em>{storeConfig.currency.symbol}</em>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            required
            value={amount}
            aria-invalid={Boolean(errors.amount)}
            onChange={(event) => setAmount(event.target.value)}
          />
        </span>
        {errors.amount ? <FieldError error={errors.amount} /> : null}
      </label>
      <label className="admin-field">
        <span>
          Note <em>optional</em>
        </span>
        <input
          type="text"
          maxLength={1000}
          value={note}
          placeholder="Supplier, invoice or models bought"
          onChange={(event) => setNote(event.target.value)}
        />
        {errors.note ? <FieldError error={errors.note} /> : null}
      </label>
      <div className="admin-form-foot">
        <span className="admin-muted">
          Cash leaves the wallet and stock value rises. This is not an expense, so trading profit does not move.
        </span>
        <button className="admin-btn sm" disabled={pending || !amount}>
          {pending ? <LoaderCircle size={14} className="admin-spin" /> : <PackagePlus size={14} />} Record purchase
        </button>
      </div>
      {result?.ok === false && !result.errors ? <FieldError error={result.message} /> : null}
    </form>
  );
}
