/**
 * Integer-only percentage maths for holders. Kept free of database imports so
 * the distribution preview in the browser uses exactly the rule the server
 * applies when it writes the ledger rows.
 */

export type ProfitShareHolder = { id: string; name?: string; profitShareBp: number };
export type ProfitSharePart = { holderId: string; amount: number };

/** The whole of the business, in basis points (100%). */
export const OWNERSHIP_TOTAL_BP = 10_000;

/**
 * The ownership rule, in one place: only active holders count, and their shares
 * must add up to exactly 100%. Returns a message naming the given total, or null
 * when the split is valid.
 */
export function ownershipProblem(holders: readonly { isActive: boolean; ownershipBp: number }[]): string | null {
  const active = holders.filter((holder) => holder.isActive);
  const total = active.reduce((sum, holder) => sum + holder.ownershipBp, 0);
  if (!active.length) return "At least one holder must stay active; a shop cannot have no owner.";
  if (total === OWNERSHIP_TOTAL_BP) return null;
  return `The active holders' ownership shares must total 100% (${OWNERSHIP_TOTAL_BP} basis points); this would total ${total} basis points.`;
}

/** Round a signed amount to the nearest whole taka, half away from zero. */
export function profitShareOf(total: number, profitShareBp: number, denominator = 10_000): number {
  if (!Number.isSafeInteger(total) || !Number.isSafeInteger(profitShareBp) || !Number.isSafeInteger(denominator))
    throw new Error("Percentages and amounts must be integers.");
  if (denominator <= 0) throw new Error("The percentage denominator must be positive.");
  const numerator = BigInt(total) * BigInt(profitShareBp);
  const divisor = BigInt(denominator);
  const negative = numerator < 0n;
  const absolute = negative ? -numerator : numerator;
  const rounded = (absolute + divisor / 2n) / divisor;
  return Number(negative ? -rounded : rounded);
}

/**
 * Split a total by profit share using largest-remainder rounding. The parts
 * always sum to the total, even for thirds, sevenths and a one-taka payment.
 * Shares are normalised by their sum, so a store whose profit shares don't add
 * up to 10000 still distributes the whole amount.
 */
export function splitByProfitShare(total: number, holders: readonly ProfitShareHolder[]): ProfitSharePart[] {
  if (!Number.isSafeInteger(total) || total <= 0) throw new Error("The distribution total must be a positive integer.");
  if (!holders.length) throw new Error("There are no active holders to pay.");
  const weights = holders.map((holder) => {
    if (!Number.isSafeInteger(holder.profitShareBp) || holder.profitShareBp < 0)
      throw new Error("Profit shares must be non-negative integers.");
    return BigInt(holder.profitShareBp);
  });
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0n);
  if (weightSum === 0n) throw new Error("Active holders have no profit share to split by.");

  const amount = BigInt(total);
  const base = weights.map((weight) => (amount * weight) / weightSum);
  const remainders = weights.map((weight) => (amount * weight) % weightSum);
  let left = amount - base.reduce((sum, part) => sum + part, 0n);

  const order = holders
    .map((holder, index) => ({ index, remainder: remainders[index], id: holder.id }))
    .sort((a, b) => (a.remainder === b.remainder ? a.id.localeCompare(b.id) : a.remainder > b.remainder ? -1 : 1));
  for (const { index } of order) {
    if (left === 0n) break;
    base[index] += 1n;
    left -= 1n;
  }

  return holders.map((holder, index) => ({ holderId: holder.id, amount: Number(base[index]) }));
}
