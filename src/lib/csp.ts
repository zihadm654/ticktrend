/**
 * Content-Security-Policy. Every response gets the base policy (next.config.ts).
 *
 * Storefront pages are prerendered static shells, so they use a static script
 * policy plus build-time SRI on external scripts. Next's inline flight scripts
 * cannot carry a per-request nonce in a prerendered shell, so static pages allow
 * inline scripts. Admin pages are dynamic and keep the stricter nonce policy
 * from src/proxy.ts.
 */
export const basePolicy = "frame-ancestors 'self'; base-uri 'self'; form-action 'self'; object-src 'none'";

const devEval = () => (process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "");

/** Static policy for prerendered storefront pages (SRI protects external scripts). */
export function staticPagePolicy() {
  return `${basePolicy}; script-src 'self' 'unsafe-inline'${devEval()}`;
}

/** Strict per-request nonce policy for dynamic admin pages. */
export function pagePolicy(nonce: string) {
  return `${basePolicy}; script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${devEval()}`;
}
