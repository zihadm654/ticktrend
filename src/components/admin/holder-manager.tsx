"use client";
import { useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { HandCoins, LoaderCircle, Plus, RefreshCw, Split, Trash2 } from "lucide-react";
import { postDistribution, postHolderMovement, saveHolders } from "@/lib/accounting/actions";
import { splitByProfitShare } from "@/lib/accounting/distribution";
import type { ActionResult } from "@/lib/admin/schema";
import { ChipChoice, FieldError } from "./fields";
import { formatMoney } from "@/lib/money";
import { storeConfig } from "../../../store.config";

export type HolderRow = {
  id?: string;
  name: string;
  ownershipBp: number;
  profitShareBp: number;
  note: string;
  isActive: boolean;
};

type Draft = HolderRow & { key: string };
export type HolderAccount = { id: string; name: string; kind: string; isActive: boolean };

const currency = storeConfig.currency.symbol;
const pct = (bp: number) => (bp / 100).toLocaleString("en-GB", { maximumFractionDigits: 2 });
const toBp = (value: string) => Math.round(Number(value) * 100);

export function HolderEditor({ holders, statementsEnabled = true }: { holders: HolderRow[]; statementsEnabled?: boolean }) {
  const router = useRouter();
  const [rows, setRows] = useState<Draft[]>(() =>
    holders.map((holder) => ({ ...holder, key: holder.id ?? crypto.randomUUID() })),
  );
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<ActionResult>();
  const activeTotal = rows.filter((row) => row.isActive).reduce((sum, row) => sum + row.ownershipBp, 0);
  const profitTotal = rows.filter((row) => row.isActive).reduce((sum, row) => sum + row.profitShareBp, 0);
  const set = <K extends keyof Draft>(key: string, field: K, value: Draft[K]) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, [field]: value } : row)));

  function save(event: FormEvent) {
    event.preventDefault();
    start(async () => {
      const result = await saveHolders(
        rows.map((row) => ({
          id: row.id,
          name: row.name,
          ownershipBp: row.ownershipBp,
          profitShareBp: row.profitShareBp,
          note: row.note || undefined,
          isActive: row.isActive,
        })),
      );
      setMessage(result);
      if (result.ok) toast.success(result.message);
      else toast.error(result.message);
      router.refresh();
    });
  }

  return (
    <form className="admin-form" onSubmit={save}>
      <div className="admin-callout" data-tone={activeTotal === 10_000 ? "good" : "bad"}>
        <p>
          Active ownership totals <strong>{pct(activeTotal)}%</strong> of 100%. Profit shares total{" "}
          <strong>{pct(profitTotal)}%</strong>; profit share is independent and is normalised when a distribution is
          split. A share change takes effect today, so statements already printed keep the share they used.
        </p>
        {message?.errors && (
          <ul>
            {Object.entries(message.errors).map(([key, value]) => (
              <li key={key}>
                <strong>{key}</strong> {value}
              </li>
            ))}
          </ul>
        )}
        {message && !message.ok && !message.errors ? <p>{message.message}</p> : null}
      </div>
      <div className="admin-table-card">
        <table className="admin-table admin-table-cards">
          <thead>
            <tr>
              <th>Holder</th>
              <th>Ownership %</th>
              <th>Profit share %</th>
              <th>Note</th>
              <th className="center">Active</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <td data-label="Holder">
                  <input
                    value={row.name}
                    maxLength={120}
                    aria-label="Holder name"
                    onChange={(e) => set(row.key, "name", e.target.value)}
                  />
                </td>
                <td data-label="Ownership %">
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    max={100}
                    step="0.01"
                    value={pct(row.ownershipBp)}
                    aria-label={`Ownership for ${row.name || "holder"}`}
                    onChange={(e) => set(row.key, "ownershipBp", Math.max(0, Math.min(10_000, toBp(e.target.value) || 0)))}
                  />
                </td>
                <td data-label="Profit share %">
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    max={100}
                    step="0.01"
                    value={pct(row.profitShareBp)}
                    aria-label={`Profit share for ${row.name || "holder"}`}
                    onChange={(e) => set(row.key, "profitShareBp", Math.max(0, Math.min(10_000, toBp(e.target.value) || 0)))}
                  />
                </td>
                <td data-label="Note">
                  <input
                    value={row.note}
                    maxLength={500}
                    placeholder="Optional"
                    aria-label={`Note for ${row.name || "holder"}`}
                    onChange={(e) => set(row.key, "note", e.target.value)}
                  />
                </td>
                <td className="center" data-label="Active">
                  <label className="admin-switch-row">
                    <span className="admin-sr-only">Switch {row.name || "holder"} on or off</span>
                    <input
                      type="checkbox"
                      role="switch"
                      className="admin-switch"
                      checked={row.isActive}
                      onChange={(e) => set(row.key, "isActive", e.target.checked)}
                    />
                  </label>
                </td>
                <td>
                  {row.id ? (
                    statementsEnabled ? (
                      <Link className="admin-btn sm ghost" href={`/admin/holders/${row.id}`}>
                        Statement
                      </Link>
                    ) : (
                      <span className="admin-muted">After go-live</span>
                    )
                  ) : (
                    <button
                      type="button"
                      className="admin-btn sm ghost"
                      aria-label={`Remove unsaved holder ${row.name || ""}`}
                      onClick={() => setRows((current) => current.filter((item) => item.key !== row.key))}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="admin-form-foot">
        <button
          type="button"
          className="admin-btn ghost"
          disabled={pending}
          onClick={() =>
            setRows((current) => [
              ...current,
              {
                key: crypto.randomUUID(),
                name: "",
                ownershipBp: 0,
                profitShareBp: 0,
                note: "",
                isActive: current.length === 0,
              },
            ])
          }
        >
          <Plus size={15} /> Add holder
        </button>
        <button type="submit" className="admin-btn primary" disabled={pending}>
          {pending && <LoaderCircle size={15} className="admin-spin" />} Save holders
        </button>
      </div>
    </form>
  );
}

export function HolderMovementForm({
  holderId,
  accounts,
  today,
}: {
  holderId: string;
  accounts: HolderAccount[];
  today: string;
}) {
  const router = useRouter();
  const [kind, setKind] = useState<"capital_contribution" | "drawing">("capital_contribution");
  const [date, setDate] = useState(today);
  const [account, setAccount] = useState(accounts.find((item) => item.isActive)?.id ?? "");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [result, setResult] = useState<ActionResult>();
  const [pending, start] = useTransition();
  const errors = result?.ok === false ? (result.errors ?? {}) : {};

  function submit(event: FormEvent) {
    event.preventDefault();
    start(async () => {
      const response = await postHolderMovement(holderId, kind, {
        occurredAt: date,
        moneyAccountId: account,
        amount: Number(amount),
        note: note || undefined,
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

  return (
    <form className="admin-form" onSubmit={submit} noValidate>
      <ChipChoice
        label="Movement"
        value={kind}
        options={["capital_contribution", "drawing"] as const}
        format={(value) => (value === "capital_contribution" ? "Capital in" : "Drawing out")}
        onChange={setKind}
      />
      <div className="admin-form-grid">
        <label className="admin-field">
          <span>Date</span>
          <input type="date" value={date} aria-invalid={Boolean(errors.occurredAt)} onChange={(e) => setDate(e.target.value)} />
          {errors.occurredAt ? <FieldError error={errors.occurredAt} /> : null}
        </label>
        <label className="admin-field">
          <span>Amount</span>
          <span className="admin-input-affix">
            <em>{currency}</em>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              value={amount}
              aria-invalid={Boolean(errors.amount)}
              onChange={(e) => setAmount(e.target.value)}
            />
          </span>
          {errors.amount ? <FieldError error={errors.amount} /> : null}
        </label>
        <label className="admin-field">
          <span>Wallet</span>
          <select value={account} aria-invalid={Boolean(errors.moneyAccountId)} onChange={(e) => setAccount(e.target.value)}>
            <option value="" disabled>
              Choose a wallet
            </option>
            {accounts.map((item) => (
              <option key={item.id} value={item.id} disabled={!item.isActive}>
                {item.name}
              </option>
            ))}
          </select>
          {errors.moneyAccountId ? <FieldError error={errors.moneyAccountId} /> : null}
        </label>
        <label className="admin-field">
          <span>Note</span>
          <input value={note} maxLength={1000} placeholder="Optional" onChange={(e) => setNote(e.target.value)} />
        </label>
      </div>
      <div className="admin-form-foot">
        <span className="admin-muted">Capital and drawings are not profit.</span>
        <button type="submit" className="admin-btn primary" disabled={pending}>
          {pending && <LoaderCircle size={15} className="admin-spin" />} Record movement
        </button>
      </div>
    </form>
  );
}

export function DistributionForm({
  holders,
  accounts,
  today,
  availableProfit,
}: {
  holders: { id: string; name: string; profitShareBp: number }[];
  accounts: HolderAccount[];
  today: string;
  /** Retained profit available today; the server re-checks it as of the chosen date. */
  availableProfit: number;
}) {
  const router = useRouter();
  const [date, setDate] = useState(today);
  const [account, setAccount] = useState(accounts.find((item) => item.isActive)?.id ?? "");
  const [total, setTotal] = useState("");
  const [note, setNote] = useState("");
  const [parts, setParts] = useState<Record<string, number>>({});
  const [result, setResult] = useState<ActionResult>();
  const [pending, start] = useTransition();
  const errors = result?.ok === false ? (result.errors ?? {}) : {};
  const allocated = holders.reduce((sum, holder) => sum + (parts[holder.id] ?? 0), 0);
  const totalNumber = Number(total);
  const balanced = Number.isSafeInteger(totalNumber) && totalNumber > 0 && allocated === totalNumber;

  function split(value: string) {
    setTotal(value);
    const amount = Number(value);
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      setParts({});
      return;
    }
    try {
      const next = splitByProfitShare(amount, holders);
      setParts(Object.fromEntries(next.map((part) => [part.holderId, part.amount])));
    } catch {
      setParts({});
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    start(async () => {
      const response = await postDistribution({
        occurredAt: date,
        moneyAccountId: account,
        total: totalNumber,
        note: note || undefined,
        allocations: holders.map((holder) => ({ holderId: holder.id, amount: parts[holder.id] ?? 0 })),
      });
      setResult(response);
      if (response.ok) {
        toast.success(response.message);
        setTotal("");
        setNote("");
        setParts({});
        router.refresh();
      } else toast.error(response.message);
    });
  }

  if (!holders.length) return <p className="admin-muted">Add at least one active holder before paying a distribution.</p>;

  const canUseAvailable = availableProfit > 0;

  return (
    <form className="admin-form" onSubmit={submit} noValidate>
      <div className="admin-callout" data-tone={canUseAvailable ? "info" : "warn"}>
        <p>
          {canUseAvailable ? (
            <>
              <strong>{formatMoney(availableProfit)}</strong> of retained profit is available today. Use it as the
              total, then adjust any part before saving. A distribution dated earlier is checked against the profit
              available on that date.
            </>
          ) : (
            <>
              No retained profit is available to distribute today. Distributions pay out profit the shop has already
              retained; they cannot create a loss.
            </>
          )}
        </p>
      </div>
      <div className="admin-form-grid">
        <label className="admin-field">
          <span>Date</span>
          <input type="date" value={date} aria-invalid={Boolean(errors.occurredAt)} onChange={(e) => setDate(e.target.value)} />
          {errors.occurredAt ? <FieldError error={errors.occurredAt} /> : null}
        </label>
        <label className="admin-field">
          <span>Total to distribute</span>
          <span className="admin-input-affix">
            <em>{currency}</em>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              value={total}
              aria-invalid={Boolean(errors.total)}
              onChange={(e) => split(e.target.value)}
            />
          </span>
          {errors.total ? <FieldError error={errors.total} /> : <small className="admin-hint">Split by profit share; edit any part before saving.</small>}
        </label>
        <label className="admin-field">
          <span>Paid from</span>
          <select value={account} aria-invalid={Boolean(errors.moneyAccountId)} onChange={(e) => setAccount(e.target.value)}>
            <option value="" disabled>
              Choose a wallet
            </option>
            {accounts.map((item) => (
              <option key={item.id} value={item.id} disabled={!item.isActive}>
                {item.name}
              </option>
            ))}
          </select>
          {errors.moneyAccountId ? <FieldError error={errors.moneyAccountId} /> : null}
        </label>
        <label className="admin-field">
          <span>Note</span>
          <input value={note} maxLength={1000} placeholder="Optional" onChange={(e) => setNote(e.target.value)} />
        </label>
      </div>
      <div className="admin-table-card">
        <table className="admin-table admin-table-cards">
          <thead>
            <tr>
              <th>Holder</th>
              <th>Profit share</th>
              <th>Amount</th>
            </tr>
          </thead>
          <tbody>
            {holders.map((holder) => (
              <tr key={holder.id}>
                <td data-label="Holder">{holder.name}</td>
                <td data-label="Profit share">{pct(holder.profitShareBp)}%</td>
                <td data-label="Amount">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1}
                    value={parts[holder.id] ?? 0}
                    aria-label={`Distribution amount for ${holder.name}`}
                    onChange={(e) => setParts((current) => ({ ...current, [holder.id]: Math.max(0, Math.trunc(Number(e.target.value) || 0)) }))}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="admin-form-foot">
        <span className="admin-muted">
          Allocated <strong>{formatMoney(allocated)}</strong> of <strong>{formatMoney(Number.isSafeInteger(totalNumber) ? totalNumber : 0)}</strong>
          {!balanced && total !== "" ? " — parts must add up to the total." : ""}
        </span>
        <span className="admin-inline">
          <button
            type="button"
            className="admin-btn sm ghost"
            disabled={pending || !canUseAvailable}
            onClick={() => split(String(availableProfit))}
          >
            <HandCoins size={14} /> Use available profit
          </button>
          <button type="button" className="admin-btn sm ghost" disabled={pending} onClick={() => split(total)}>
            <RefreshCw size={14} /> Re-split
          </button>
          <button type="submit" className="admin-btn primary" disabled={pending || !balanced}>
            {pending && <LoaderCircle size={15} className="admin-spin" />} <Split size={15} /> Save distribution
          </button>
        </span>
      </div>
    </form>
  );
}
