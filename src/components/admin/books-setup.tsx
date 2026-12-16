"use client";
import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CalendarDays, LoaderCircle, Wallet } from "lucide-react";
import { changeGoLiveDate, createDefaultWallets, setupBooks } from "@/lib/accounting/actions";
import { ACCOUNT_KIND_LABELS } from "@/lib/accounting/kinds";
import type { ActionResult } from "@/lib/admin/schema";
import { FieldError } from "./fields";
import { formatMoney } from "@/lib/money";
import { storeConfig } from "../../../store.config";

export type SetupAccount = { id: string; name: string; kind: keyof typeof ACCOUNT_KIND_LABELS; isActive: boolean };
export type SetupHolder = { id: string; name: string; ownershipBp: number; isActive: boolean };

const pct = (bp: number) => `${(bp / 100).toLocaleString("en-GB", { maximumFractionDigits: 2 })}%`;
const amountOf = (value: string | undefined) => {
  const amount = Number(value || 0);
  return Number.isFinite(amount) ? Math.trunc(amount) : 0;
};

export function BooksSetup({
  accounts,
  holders,
  today,
}: {
  accounts: SetupAccount[];
  holders: SetupHolder[];
  today: string;
}) {
  const router = useRouter();
  const [date, setDate] = useState(today);
  const [openingStock, setOpeningStock] = useState("");
  const [balances, setBalances] = useState<Record<string, string>>({});
  const [capital, setCapital] = useState<Record<string, string>>({});
  const [result, setResult] = useState<ActionResult>();
  const [pending, start] = useTransition();
  const errors = result?.ok === false ? (result.errors ?? {}) : {};
  const activeAccounts = accounts.filter((account) => account.isActive);
  const ready = activeAccounts.length > 0;

  const totalCash = accounts.reduce((sum, account) => sum + amountOf(balances[account.id]), 0);
  const totalCapital = holders.reduce((sum, holder) => sum + Math.max(0, amountOf(capital[holder.id])), 0);

  function submit(event: FormEvent) {
    event.preventDefault();
    start(async () => {
      const response = await setupBooks({
        goLiveDate: date,
        openingStock: Math.max(0, amountOf(openingStock)),
        balances: accounts.map((account) => ({
          moneyAccountId: account.id,
          amount: amountOf(balances[account.id]),
        })),
        capital: holders.map((holder) => ({
          holderId: holder.id,
          amount: Math.max(0, amountOf(capital[holder.id])),
        })),
      });
      setResult(response);
      if (response.ok) {
        toast.success(response.message);
        router.refresh();
      } else toast.error(response.message);
    });
  }

  return (
    <form className="admin-form" onSubmit={submit} noValidate>
      <section className="admin-panel">
        <div className="admin-panel-head">
          <div>
            <h2>
              <CalendarDays size={16} aria-hidden /> Start the books
            </h2>
            <p>One save writes the date, every opening balance and each holder&apos;s opening capital. It cannot be saved twice.</p>
          </div>
        </div>
        <div className="admin-form-grid">
          <label className="admin-field">
            <span>Go-live date</span>
            <input
              type="date"
              value={date}
              aria-invalid={Boolean(errors.goLiveDate)}
              onChange={(event) => setDate(event.target.value)}
            />
            {errors.goLiveDate ? (
              <FieldError error={errors.goLiveDate} />
            ) : (
              <small className="admin-hint">The day the books begin. Nothing before it is counted.</small>
            )}
          </label>
        </div>
      </section>

      <section className="admin-panel">
        <div className="admin-panel-head">
          <div>
            <h2>
              <Wallet size={16} aria-hidden /> Opening balances
            </h2>
            <p>What each wallet holds on the go-live date. Zero records nothing.</p>
          </div>
        </div>
        <div className="admin-table-card">
          <table className="admin-table admin-table-cards">
            <thead>
              <tr>
                <th>Wallet</th>
                <th>Kind</th>
                <th>Opening balance</th>
              </tr>
            </thead>
            <tbody>
              {accounts.map((account) => (
                <tr key={account.id}>
                  <td data-label="Wallet">{account.name}</td>
                  <td data-label="Kind">{ACCOUNT_KIND_LABELS[account.kind]}</td>
                  <td data-label="Opening balance">
                    <span className="admin-input-affix">
                      <em>{storeConfig.currency.symbol}</em>
                      <input
                        type="number"
                        inputMode="numeric"
                        step={1}
                        value={balances[account.id] ?? ""}
                        placeholder="0"
                        disabled={!account.isActive}
                        aria-label={`Opening balance for ${account.name}`}
                        aria-invalid={Boolean(errors[`balances.${account.id}`])}
                        onChange={(event) =>
                          setBalances((current) => ({ ...current, [account.id]: event.target.value }))
                        }
                      />
                    </span>
                    {errors[`balances.${account.id}`] ? <FieldError error={errors[`balances.${account.id}`]} /> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!accounts.length ? <WalletSeedButton /> : null}
        </div>
      </section>

      <section className="admin-panel">
        <div className="admin-panel-head">
          <div>
            <h2>
              <Wallet size={16} aria-hidden /> Opening stock
            </h2>
            <p>
              What the watches already on the shelf cost the business on that day. This is an asset, not cash, and
              not an expense: its cost becomes COGS only when a watch is delivered.
            </p>
          </div>
        </div>
        <div className="admin-form-grid">
          <label className="admin-field">
            <span>Stock at cost</span>
            <span className="admin-input-affix">
              <em>{storeConfig.currency.symbol}</em>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                value={openingStock}
                placeholder="0"
                aria-label="Opening stock at cost"
                aria-invalid={Boolean(errors.openingStock)}
                onChange={(event) => setOpeningStock(event.target.value)}
              />
            </span>
            {errors.openingStock ? (
              <FieldError error={errors.openingStock} />
            ) : (
              <small className="admin-hint">
                Leave zero if the shelves were empty. Later supplier payments are recorded from the books page.
              </small>
            )}
          </label>
        </div>
      </section>

      <section className="admin-panel">
        <div className="admin-panel-head">
          <div>
            <h2>
              <CalendarDays size={16} aria-hidden /> Opening capital
            </h2>
            <p>
              What each holder already had in the business on that day. This is their claim, not more cash: it does
              not change the wallet balances above.
            </p>
          </div>
        </div>
        <div className="admin-table-card">
          <table className="admin-table admin-table-cards">
            <thead>
              <tr>
                <th>Holder</th>
                <th>Ownership</th>
                <th>Opening capital</th>
              </tr>
            </thead>
            <tbody>
              {holders.map((holder) => (
                <tr key={holder.id}>
                  <td data-label="Holder">
                    {holder.name}
                    {holder.isActive ? "" : " (switched off)"}
                  </td>
                  <td data-label="Ownership">{pct(holder.ownershipBp)}</td>
                  <td data-label="Opening capital">
                    <span className="admin-input-affix">
                      <em>{storeConfig.currency.symbol}</em>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        step={1}
                        value={capital[holder.id] ?? ""}
                        placeholder="0"
                        aria-label={`Opening capital for ${holder.name}`}
                        aria-invalid={Boolean(errors[`capital.${holder.id}`])}
                        onChange={(event) => setCapital((current) => ({ ...current, [holder.id]: event.target.value }))}
                      />
                    </span>
                    {errors[`capital.${holder.id}`] ? <FieldError error={errors[`capital.${holder.id}`]} /> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!holders.length ? (
            <p className="admin-muted">No holders exist yet. Add at least one owner before starting the books.</p>
          ) : null}
        </div>
      </section>

      <div className="admin-form-foot">
        <span className="admin-muted">
          Opening cash <strong>{formatMoney(totalCash)}</strong> · stock{" "}
          <strong>{formatMoney(Math.max(0, amountOf(openingStock)))}</strong> · capital{" "}
          <strong>{formatMoney(totalCapital)}</strong>
          {totalCash + Math.max(0, amountOf(openingStock)) !== totalCapital
            ? " — capital is the holders' claim and need not match the assets."
            : ""}
        </span>
        <button type="submit" className="admin-btn primary" disabled={pending || !ready}>
          {pending && <LoaderCircle size={15} className="admin-spin" />} Start the books
        </button>
      </div>
    </form>
  );
}

function WalletSeedButton() {
  const router = useRouter();
  const [result, setResult] = useState<ActionResult>();
  const [pending, start] = useTransition();

  function create() {
    start(async () => {
      const response = await createDefaultWallets();
      setResult(response);
      if (response.ok) {
        toast.success(response.message);
        router.refresh();
      } else toast.error(response.message);
    });
  }

  return (
    <div className="admin-empty">
      <strong>No wallets yet</strong>
      <p>Create one wallet per enabled payment method plus a bank account from the store config.</p>
      <button type="button" className="admin-btn primary" disabled={pending} onClick={create}>
        {pending && <LoaderCircle size={15} className="admin-spin" />} Create wallets
      </button>
      {result?.ok === false ? <FieldError error={result.message} /> : null}
    </div>
  );
}

export function GoLiveDateForm({ date }: { date: string }) {
  const router = useRouter();
  const [value, setValue] = useState(date);
  const [result, setResult] = useState<ActionResult>();
  const [pending, start] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    start(async () => {
      const response = await changeGoLiveDate(value);
      setResult(response);
      if (response.ok) {
        toast.success(response.message);
        router.refresh();
      } else toast.error(response.message);
    });
  }

  return (
    <form className="admin-form" onSubmit={submit} noValidate>
      <div className="admin-form-grid">
        <label className="admin-field">
          <span>Books begin on</span>
          <input type="date" value={value} onChange={(event) => setValue(event.target.value)} />
          {result?.ok === false && !result.errors ? <FieldError error={result.message} /> : null}
        </label>
      </div>
      <div className="admin-form-foot">
        <span className="admin-muted">Can only move while no ledger entry exists; history is never rewritten.</span>
        <button type="submit" className="admin-btn primary" disabled={pending || value === date}>
          {pending && <LoaderCircle size={15} className="admin-spin" />} Save date
        </button>
      </div>
    </form>
  );
}
