"use client";
import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, LoaderCircle, Plus, RotateCcw } from "lucide-react";
import {
  createExpense,
  deleteExpenseCategory,
  reorderExpenseCategories,
  saveExpenseCategory,
  setExpenseCategoryActive,
  voidExpense,
} from "@/lib/accounting/actions";
import type { ActionResult } from "@/lib/admin/schema";
import { ConfirmButton, FieldError } from "./fields";
import { storeConfig } from "../../../store.config";

export type ExpenseAccount = { id: string; name: string; kind: string; isActive: boolean };
export type ExpenseCategory = {
  id: string;
  name: string;
  isActive: boolean;
  isOverhead: boolean;
  sortOrder: number;
  usedCount: number;
};

const currency = storeConfig.currency.symbol;

export function ExpenseForm({
  categories,
  accounts,
  today,
}: {
  categories: ExpenseCategory[];
  accounts: ExpenseAccount[];
  today: string;
}) {
  const router = useRouter();
  const [date, setDate] = useState(today);
  const [category, setCategory] = useState(categories.find((c) => c.isActive)?.id ?? "");
  const [account, setAccount] = useState(accounts.find((a) => a.isActive)?.id ?? "");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [receipt, setReceipt] = useState("");
  const [result, setResult] = useState<ActionResult>();
  const [pending, start] = useTransition();
  const errors = result?.ok === false ? (result.errors ?? {}) : {};
  const ready = categories.some((c) => c.isActive) && accounts.some((a) => a.isActive);

  function submit(event: FormEvent) {
    event.preventDefault();
    start(async () => {
      const r = await createExpense({
        occurredAt: date,
        expenseCategoryId: category,
        moneyAccountId: account,
        amount: Number(amount),
        note: note || undefined,
        receipt: receipt || undefined,
      });
      setResult(r);
      if (r.ok) {
        toast.success(r.message);
        setAmount("");
        setNote("");
        setReceipt("");
        router.refresh();
      } else toast.error(r.message);
    });
  }

  return (
    <form className="admin-form" onSubmit={submit} noValidate>
      {!ready && (
        <div className="admin-callout" data-tone="bad">
          <p>
            Add an active category and money account first. Categories are managed below; accounts come from the
            accounting setup.
          </p>
        </div>
      )}
      <div className="admin-form-grid">
        <label className="admin-field">
          <span>Date</span>
          <input
            type="date"
            value={date}
            max="9999-12-31"
            aria-invalid={Boolean(errors.occurredAt)}
            onChange={(e) => setDate(e.target.value)}
          />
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
              placeholder="0"
              value={amount}
              aria-invalid={Boolean(errors.amount)}
              onChange={(e) => setAmount(e.target.value)}
            />
          </span>
          {errors.amount ? <FieldError error={errors.amount} /> : <small className="admin-hint">Whole taka, no decimals.</small>}
        </label>
        <label className="admin-field">
          <span>Category</span>
          <select value={category} onChange={(e) => setCategory(e.target.value)} aria-invalid={Boolean(errors.expenseCategoryId)}>
            <option value="" disabled>
              Choose a category
            </option>
            {categories.map((c) => (
              <option key={c.id} value={c.id} disabled={!c.isActive}>
                {c.name}
                {c.isActive ? "" : " (switched off)"}
              </option>
            ))}
          </select>
          {errors.expenseCategoryId ? <FieldError error={errors.expenseCategoryId} /> : null}
        </label>
        <label className="admin-field">
          <span>Paid from</span>
          <select value={account} onChange={(e) => setAccount(e.target.value)} aria-invalid={Boolean(errors.moneyAccountId)}>
            <option value="" disabled>
              Choose a wallet
            </option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id} disabled={!a.isActive}>
                {a.name}
                {a.isActive ? "" : " (inactive)"}
              </option>
            ))}
          </select>
          {errors.moneyAccountId ? <FieldError error={errors.moneyAccountId} /> : null}
        </label>
        <label className="admin-field span-all">
          <span>Note</span>
          <input
            value={note}
            maxLength={1000}
            placeholder="e.g. Courier settlement for last week"
            onChange={(e) => setNote(e.target.value)}
          />
          {errors.note ? <FieldError error={errors.note} /> : null}
        </label>
        <label className="admin-field span-all">
          <span>Receipt reference (optional)</span>
          <input
            value={receipt}
            maxLength={300}
            placeholder="Receipt number, bKash TrxID or a short reference"
            onChange={(e) => setReceipt(e.target.value)}
          />
          {errors.receipt ? <FieldError error={errors.receipt} /> : <small className="admin-hint">Attach the number, never the money itself.</small>}
        </label>
      </div>
      <div className="admin-form-foot">
        <span className="admin-muted">Recorded against the selected wallet immediately.</span>
        <button type="submit" className="admin-btn primary" disabled={pending || !ready}>
          {pending && <LoaderCircle size={15} className="admin-spin" />} Record expense
        </button>
      </div>
    </form>
  );
}

export function VoidExpenseButton({ id, label = "Void" }: { id: string; label?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <ConfirmButton
      title="Void this expense?"
      body="The original row stays visible and a reversal is posted in the same period. Nothing is deleted."
      confirmLabel="Void expense"
      disabled={pending}
      onConfirm={() =>
        start(async () => {
          const r = await voidExpense(id);
          if (r.ok) toast.success(r.message);
          else toast.error(r.message);
          router.refresh();
        })
      }
    >
      <RotateCcw size={14} /> {label}
    </ConfirmButton>
  );
}

export function ExpenseCategories({ rows }: { rows: ExpenseCategory[] }) {
  const router = useRouter();
  const [items, setItems] = useState(rows);
  const [name, setName] = useState("");
  const [pending, start] = useTransition();
  const changed = items.some((row, index) => row.id !== rows[index]?.id);

  function move(from: number, to: number) {
    if (to < 0 || to >= items.length) return;
    const next = [...items];
    next.splice(to, 0, next.splice(from, 1)[0]);
    setItems(next);
  }

  function add(event: FormEvent) {
    event.preventDefault();
    start(async () => {
      const r = await saveExpenseCategory(undefined, { name });
      if (r.ok) {
        toast.success(r.message);
        setName("");
        router.refresh();
      } else toast.error(r.message);
    });
  }

  function saveOrder() {
    start(async () => {
      const r = await reorderExpenseCategories(items.map((row) => row.id));
      if (r.ok) toast.success(r.message);
      else toast.error(r.message);
      router.refresh();
    });
  }

  return (
    <div className="admin-stack">
      <form className="admin-inline" onSubmit={add}>
        <label className="admin-field admin-search-field">
          <span className="admin-sr-only">New category name</span>
          <input
            value={name}
            maxLength={80}
            placeholder="New category, e.g. Packaging"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <button type="submit" className="admin-btn" disabled={pending || !name.trim()}>
          <Plus size={15} /> Add category
        </button>
      </form>
      <div className="admin-table-card">
        <table className="admin-table admin-table-cards">
          <thead>
            <tr>
              <th>Category</th>
              <th>Used</th>
              <th>Status</th>
              <th className="center">Overhead</th>
              <th className="center">Order</th>
              <th className="center">Active</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((row, index) => (
              <CategoryRow
                key={row.id}
                row={row}
                index={index}
                first={index === 0}
                last={index === items.length - 1}
                pending={pending}
                onMove={move}
              />
            ))}
          </tbody>
        </table>
      </div>
      <div className="admin-savebar" data-visible={changed || undefined}>
        <span>
          <i aria-hidden /> New category order not saved
        </span>
        <div>
          <button type="button" className="admin-btn sm ghost" disabled={pending} onClick={() => setItems(rows)}>
            Reset
          </button>
          <button type="button" className="admin-btn sm primary" disabled={pending} onClick={saveOrder}>
            {pending && <LoaderCircle size={14} className="admin-spin" />} Save order
          </button>
        </div>
      </div>
    </div>
  );
}

function CategoryRow({
  row,
  index,
  first,
  last,
  pending,
  onMove,
}: {
  row: ExpenseCategory;
  index: number;
  first: boolean;
  last: boolean;
  pending: boolean;
  onMove: (from: number, to: number) => void;
}) {
  const router = useRouter();
  const [name, setName] = useState(row.name);
  const [busy, start] = useTransition();
  const disabled = pending || busy;

  function saveName() {
    start(async () => {
      const r = await saveExpenseCategory(row.id, { name });
      if (r.ok) toast.success(r.message);
      else toast.error(r.message);
      router.refresh();
    });
  }

  function toggle(active: boolean) {
    start(async () => {
      const r = await setExpenseCategoryActive(row.id, active);
      if (r.ok) toast.success(r.message);
      else toast.error(r.message);
      router.refresh();
    });
  }

  function toggleOverhead(isOverhead: boolean) {
    start(async () => {
      const r = await saveExpenseCategory(row.id, { name: row.name, isOverhead });
      if (r.ok) toast.success(r.message);
      else toast.error(r.message);
      router.refresh();
    });
  }

  function remove() {
    start(async () => {
      const r = await deleteExpenseCategory(row.id);
      if (r.ok) toast.success(r.message);
      else toast.error(r.message);
      router.refresh();
    });
  }

  return (
    <tr>
      <td data-label="Category">
        <span className="admin-inline">
          <input
            value={name}
            maxLength={80}
            aria-label={`Name for ${row.name}`}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => name.trim() && name !== row.name && saveName()}
          />
        </span>
      </td>
      <td data-label="Used">{row.usedCount ? `${row.usedCount} ${row.usedCount === 1 ? "entry" : "entries"}` : <span className="admin-muted">Unused</span>}</td>
      <td data-label="Status">{row.isActive ? "On" : <span className="admin-muted">Off</span>}</td>
      <td className="center" data-label="Overhead">
        <label className="admin-switch-row">
          <span className="admin-sr-only">Allocate {row.name} across sold units</span>
          <input
            type="checkbox"
            role="switch"
            className="admin-switch"
            checked={row.isOverhead}
            disabled={disabled}
            onChange={(e) => toggleOverhead(e.target.checked)}
          />
        </label>
      </td>
      <td className="center" data-label="Order">
        <span className="admin-sort-moves">
          <button type="button" className="admin-btn icon sm ghost" aria-label={`Move ${row.name} up`} disabled={first || disabled} onClick={() => onMove(index, index - 1)}>
            <ArrowUp size={14} />
          </button>
          <button type="button" className="admin-btn icon sm ghost" aria-label={`Move ${row.name} down`} disabled={last || disabled} onClick={() => onMove(index, index + 1)}>
            <ArrowDown size={14} />
          </button>
        </span>
      </td>
      <td className="center" data-label="Active">
        <label className="admin-switch-row">
          <span className="admin-sr-only">Switch {row.name} on or off</span>
          <input
            type="checkbox"
            role="switch"
            className="admin-switch"
            checked={row.isActive}
            disabled={disabled}
            onChange={(e) => toggle(e.target.checked)}
          />
        </label>
      </td>
      <td>
        {row.usedCount ? (
          <span className="admin-muted admin-nowrap">In use</span>
        ) : (
          <ConfirmButton
            title={`Delete ${row.name}?`}
            body="This category has never been used, so it can be removed. Used categories are switched off instead."
            confirmLabel="Delete category"
            disabled={disabled}
            onConfirm={remove}
          >
            Delete
          </ConfirmButton>
        )}
      </td>
    </tr>
  );
}
