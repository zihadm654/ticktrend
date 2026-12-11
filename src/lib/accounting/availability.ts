import { env } from "@/lib/env";
import { storeConfig } from "../../../store.config";

/**
 * Accounting is private books. It is on only when the store turns the feature
 * on, and never in the public demo — accounting tables live in the public
 * schema, so a sandboxed write would target a table that does not exist there.
 */
export function isAccountingEnabled(): boolean {
  return storeConfig.features.accounting && !env.DEMO_MODE;
}

/**
 * Every ledger entry point calls this. Callers that react to an order
 * transition must check {@link isAccountingEnabled} first so the transition
 * still succeeds in demo mode and with the flag off.
 */
export function assertAccountingEnabled(): void {
  if (!isAccountingEnabled()) throw new Error("Accounting is disabled.");
}
