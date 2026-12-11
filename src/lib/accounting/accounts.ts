import { sql } from "drizzle-orm";
import { db } from "@/db";
import { moneyAccounts } from "@/db/schema";
import { storeConfig } from "../../../store.config";
import { ACCOUNT_KIND_LABELS } from "./kinds";

type NewAccount = typeof moneyAccounts.$inferInsert;

/**
 * One wallet per enabled payment method plus a bank account. The same list is
 * used by the setup screen's "create wallets" recovery and by the demo seed, so
 * a store can always start from the configured ways customers actually pay.
 */
export function defaultMoneyAccounts(): NewAccount[] {
  const methods = storeConfig.checkout.paymentMethods;
  const rows: NewAccount[] = [];
  if (methods.cod.enabled) rows.push({ name: ACCOUNT_KIND_LABELS.cash, kind: "cash" });
  if (methods.bkash.enabled) rows.push({ name: ACCOUNT_KIND_LABELS.bkash, kind: "bkash" });
  if (methods.nagad.enabled) rows.push({ name: ACCOUNT_KIND_LABELS.nagad, kind: "nagad" });
  rows.push({ name: ACCOUNT_KIND_LABELS.bank, kind: "bank" });
  return rows;
}

/**
 * Fill an empty wallet table from the store config. Returns how many rows were
 * written; an existing wallet stops it, so it can never duplicate a store's own
 * accounts.
 */
export async function ensureDefaultMoneyAccounts(): Promise<number> {
  const [row] = await db.select({ count: sql<string>`count(*)::int` }).from(moneyAccounts);
  if (Number(row?.count ?? 0) > 0) return 0;
  const rows = defaultMoneyAccounts();
  await db.insert(moneyAccounts).values(rows);
  return rows.length;
}
