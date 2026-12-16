/**
 * Actual profit from frozen order-line costs plus the order's courier cost and
 * its share of the shop's overhead. This is an operational view; the ledger
 * remains authoritative for cash, cost of goods and trading profit.
 *
 * Returns are line-level. A unit that came back and is fit for the shelf gives
 * its cost back; a damaged unit keeps its cost as a real loss. Product sales use
 * the sold units only, while the courier bill stays with the parcel.
 */

export type ActualProfitLineInput = {
  id: string;
  productName: string;
  variantLabel: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  /** Frozen at confirmation. Null only on legacy lines awaiting correction. */
  costPrice: number | null;
  /** Units returned across every return event. */
  returnedQuantity?: number;
  /** Returned units fit for the shelf. */
  restockedQuantity?: number;
};

export type ActualProfitLine = ActualProfitLineInput & {
  /** Units the customer kept. */
  soldUnits: number;
  returnedUnits: number;
  restockedUnits: number;
  /** Returned units that never went back on the shelf. */
  damagedUnits: number;
  /** Discount spread across lines by line value, for the sold units only. */
  discountShare: number;
  /** Line value after its sold-unit discount share. */
  productSales: number;
  /** Delivery fee kept by the order, spread by sold units. */
  deliveryShare: number;
  /** Actual courier cost, spread by sold units. */
  courierShare: number;
  /** Delivery fee minus courier cost on this line. */
  deliveryNet: number;
  /** Overhead allocated to the order, spread by sold units. */
  overheadShare: number;
  /** Cost of sold and damaged units. Restocked units give their cost back. */
  productCost: number | null;
  /** Purchase cost plus courier and overhead shares, divided by sold units. */
  actualUnitCost: number | null;
  unitProfit: number | null;
  actualProfit: number | null;
};

export type OrderActualProfit = {
  lines: ActualProfitLine[];
  /** Units ordered. */
  totalUnits: number;
  soldUnits: number;
  returnedUnits: number;
  restockedUnits: number;
  damagedUnits: number;
  /** True when every ordered unit came back. */
  fullyReturned: boolean;
  /** What the customer kept paying: sold product sales plus any kept delivery. */
  revenue: number;
  /** Line sales after discount, before delivery, for sold units only. */
  productSales: number;
  /** Delivery fee kept by the order. A full return refunds it. */
  deliveryFee: number;
  courierCost: number;
  deliveryNet: number;
  /** Cost of sold and damaged units, or null when a legacy line has none. */
  productCost: number | null;
  overhead: number;
  /** Courier plus damaged cost a fully returned order still carries. */
  writeOff: number;
  actualProfit: number | null;
  /** False while any cost-bearing line lacks a frozen cost. */
  complete: boolean;
  /** True when an order has a legacy line waiting for a cost correction. */
  correctionNeeded: boolean;
  returned: boolean;
};

export type LineReturnNumbers = {
  soldUnits: number;
  returnedUnits: number;
  restockedUnits: number;
  damagedUnits: number;
};

const clamp = (value: number | undefined, low: number, high: number) => {
  const number = Number.isFinite(value) ? Math.trunc(value as number) : 0;
  return Math.max(low, Math.min(high, number));
};

/**
 * Resolve how many of a line's units are sold, back on the shelf or damaged.
 * Legacy returned orders were whole-order returns with no per-line rows, so the
 * flag treats every unrecorded unit as returned and restocked.
 */
export function lineReturnNumbers(
  line: ActualProfitLineInput,
  legacyReturned = false,
): LineReturnNumbers {
  const quantity = Math.max(0, Math.trunc(line.quantity));
  const recordedReturned = clamp(line.returnedQuantity, 0, quantity);
  const recordedRestocked = clamp(line.restockedQuantity, 0, recordedReturned);
  const returnedUnits = legacyReturned ? quantity : recordedReturned;
  const restockedUnits = legacyReturned
    ? Math.min(quantity, recordedRestocked + (quantity - recordedReturned))
    : recordedRestocked;
  return {
    soldUnits: quantity - returnedUnits,
    returnedUnits,
    restockedUnits,
    damagedUnits: returnedUnits - restockedUnits,
  };
}

/**
 * Split an integer amount across weights so the shares add up exactly. The
 * largest remainder decides the odd units, and ties keep input order, so the
 * same order always gets the same allocation.
 */
export function allocateMoney(total: number, weights: readonly number[]): number[] {
  if (!weights.length) return [];
  const sign = total < 0 ? -1 : 1;
  const amount = Math.abs(total);
  const safeWeights = weights.map((weight) => (Number.isFinite(weight) && weight > 0 ? weight : 0));
  const weightTotal = safeWeights.reduce((sum, weight) => sum + weight, 0);

  if (weightTotal === 0) {
    const base = Math.floor(amount / safeWeights.length);
    let remainder = amount - base * safeWeights.length;
    return safeWeights.map(() => {
      const share = base + (remainder > 0 ? 1 : 0);
      if (remainder > 0) remainder -= 1;
      return sign * share;
    });
  }

  const parts = safeWeights.map((weight, index) => {
    const exact = (amount * weight) / weightTotal;
    const floor = Math.floor(exact);
    return { index, floor, fraction: exact - floor };
  });
  let remainder = amount - parts.reduce((sum, part) => sum + part.floor, 0);
  const order = [...parts].sort(
    (left, right) => right.fraction - left.fraction || left.index - right.index,
  );
  for (const part of order) {
    if (remainder <= 0) break;
    part.floor += 1;
    remainder -= 1;
  }
  return parts
    .sort((left, right) => left.index - right.index)
    .map((part) => sign * part.floor);
}

export function calculateOrderActualProfit(
  input: {
    lines: readonly ActualProfitLineInput[];
    subtotal: number;
    discount: number;
    deliveryFee: number;
    courierCost: number;
    overhead: number;
  },
  options: { returned?: boolean } = {},
): OrderActualProfit {
  const legacyReturned = options.returned === true;
  const numbers = input.lines.map((line) => lineReturnNumbers(line, legacyReturned));
  const totalUnits = numbers.reduce((total, line) => total + line.soldUnits + line.returnedUnits, 0);
  const soldUnits = numbers.reduce((total, line) => total + line.soldUnits, 0);
  const returnedUnits = numbers.reduce((total, line) => total + line.returnedUnits, 0);
  const restockedUnits = numbers.reduce((total, line) => total + line.restockedUnits, 0);
  const damagedUnits = returnedUnits - restockedUnits;
  const fullyReturned = totalUnits > 0 && soldUnits === 0;

  // A fully restocked line never consumes its cost, so a missing frozen cost is
  // not a correction case there. Sold and damaged units still need one.
  const correctionNeeded = input.lines.some(
    (line, index) =>
      line.costPrice === null && numbers[index].soldUnits + numbers[index].damagedUnits > 0,
  );

  // Discounts follow the same per-unit allocation the return action uses, so a
  // full return nets the line to zero exactly against its sale_return row.
  const discountShares = allocateMoney(
    input.discount,
    input.lines.map((line) => line.lineTotal),
  );
  const unitDiscounts = input.lines.map((line, index) => {
    const quantity = Math.max(0, Math.trunc(line.quantity));
    return allocateMoney(
      discountShares[index] ?? 0,
      Array.from({ length: quantity }, () => 1),
    );
  });

  // Courier belongs to the parcel and overhead only to units the customer kept.
  // A fully returned parcel carries neither on its lines; the write-off below
  // keeps the courier bill honest.
  const soldWeights = numbers.map((line) => line.soldUnits);
  const deliveryFee = fullyReturned ? 0 : input.deliveryFee;
  const overhead = fullyReturned ? 0 : input.overhead;
  const deliveryShares = allocateMoney(deliveryFee, soldWeights);
  const courierShares = allocateMoney(fullyReturned ? 0 : input.courierCost, soldWeights);
  const overheadShares = allocateMoney(overhead, soldWeights);

  const lines = input.lines.map((line, index): ActualProfitLine => {
    const lineNumbers = numbers[index];
    const costBearing = lineNumbers.soldUnits + lineNumbers.damagedUnits;
    const soldDiscount = (unitDiscounts[index] ?? [])
      .slice(lineNumbers.returnedUnits)
      .reduce((total, value) => total + value, 0);
    const productSales = line.unitPrice * lineNumbers.soldUnits - soldDiscount;
    const deliveryShare = deliveryShares[index] ?? 0;
    const courierShare = courierShares[index] ?? 0;
    const overheadShare = overheadShares[index] ?? 0;
    const productCost =
      line.costPrice === null ? (costBearing > 0 ? null : 0) : line.costPrice * costBearing;
    const actualProfit =
      productCost === null
        ? null
        : productSales + deliveryShare - courierShare - overheadShare - productCost;
    return {
      ...line,
      ...lineNumbers,
      discountShare: soldDiscount,
      productSales,
      deliveryShare,
      courierShare,
      deliveryNet: deliveryShare - courierShare,
      overheadShare,
      productCost,
      actualUnitCost:
        productCost === null || lineNumbers.soldUnits === 0
          ? null
          : Math.round((productCost + courierShare + overheadShare) / lineNumbers.soldUnits),
      unitProfit:
        actualProfit === null || lineNumbers.soldUnits === 0
          ? null
          : Math.round(actualProfit / lineNumbers.soldUnits),
      actualProfit,
    };
  });

  const productSales = lines.reduce((total, line) => total + line.productSales, 0);
  const productCost = correctionNeeded
    ? null
    : lines.reduce((total, line) => total + (line.productCost ?? 0), 0);
  const damagedCost = lines.reduce(
    (total, line) =>
      total + (line.costPrice === null ? 0 : line.costPrice * line.damagedUnits),
    0,
  );
  // A returned parcel has no sold unit left to carry its courier bill, and a
  // damaged unit has no sale to absorb its cost. Both stay a visible write-off.
  const writeOff = fullyReturned ? damagedCost + input.courierCost : 0;
  const actualProfit = correctionNeeded
    ? null
    : productSales + deliveryFee - input.courierCost - overhead - (productCost ?? 0);

  return {
    lines,
    totalUnits,
    soldUnits,
    returnedUnits,
    restockedUnits,
    damagedUnits,
    fullyReturned,
    revenue: productSales + deliveryFee,
    productSales,
    deliveryFee,
    courierCost: input.courierCost,
    deliveryNet: deliveryFee - input.courierCost,
    productCost,
    overhead,
    writeOff,
    actualProfit,
    complete: !correctionNeeded,
    correctionNeeded,
    returned: legacyReturned || returnedUnits > 0,
  };
}
