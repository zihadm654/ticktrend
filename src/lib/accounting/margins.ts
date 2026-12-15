/**
 * Actual profit from frozen order-line costs plus the order's courier cost and
 * its share of the shop's overhead. This is an operational view; the ledger
 * remains authoritative for cash, cost of goods and trading profit.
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
};

export type ActualProfitLine = ActualProfitLineInput & {
  /** Discount spread across lines by line value. */
  discountShare: number;
  /** Line value after its discount share. */
  productSales: number;
  /** Delivery fee charged to the customer, spread by quantity. */
  deliveryShare: number;
  /** Actual courier cost, spread by quantity. */
  courierShare: number;
  /** Delivery fee minus courier cost on this line. */
  deliveryNet: number;
  /** Overhead allocated to the order, spread by quantity. */
  overheadShare: number;
  productCost: number | null;
  /** Purchase cost plus courier and overhead shares, divided by units. */
  actualUnitCost: number | null;
  unitProfit: number | null;
  actualProfit: number | null;
};

export type OrderActualProfit = {
  lines: ActualProfitLine[];
  totalUnits: number;
  /** What the customer paid: subtotal + delivery fee − discount. */
  revenue: number;
  /** Line sales after discount, before delivery. */
  productSales: number;
  deliveryFee: number;
  courierCost: number;
  deliveryNet: number;
  /** Frozen purchase cost of every line, or null when a legacy line has none. */
  productCost: number | null;
  overhead: number;
  actualProfit: number | null;
  /** False while any line lacks a frozen cost. */
  complete: boolean;
  /** True when the order has a legacy line waiting for a cost correction. */
  correctionNeeded: boolean;
  returned: boolean;
};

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
  const returned = options.returned === true;
  const totalUnits = input.lines.reduce((total, line) => total + line.quantity, 0);
  const correctionNeeded = input.lines.some((line) => line.costPrice === null);

  if (returned) {
    const lines = input.lines.map(
      (line): ActualProfitLine => ({
        ...line,
        discountShare: 0,
        productSales: 0,
        deliveryShare: 0,
        courierShare: 0,
        deliveryNet: 0,
        overheadShare: 0,
        productCost: line.costPrice === null ? null : 0,
        actualUnitCost: null,
        unitProfit: 0,
        actualProfit: line.costPrice === null ? null : 0,
      }),
    );
    return {
      lines,
      totalUnits,
      revenue: 0,
      productSales: 0,
      deliveryFee: 0,
      courierCost: 0,
      deliveryNet: 0,
      productCost: correctionNeeded ? null : 0,
      overhead: 0,
      actualProfit: correctionNeeded ? null : 0,
      complete: !correctionNeeded,
      correctionNeeded,
      returned,
    };
  }

  const quantities = input.lines.map((line) => line.quantity);
  const discountShares = allocateMoney(
    input.discount,
    input.lines.map((line) => line.lineTotal),
  );
  const deliveryShares = allocateMoney(input.deliveryFee, quantities);
  const courierShares = allocateMoney(input.courierCost, quantities);
  const overheadShares = allocateMoney(input.overhead, quantities);

  const lines = input.lines.map((line, index): ActualProfitLine => {
    const discountShare = discountShares[index] ?? 0;
    const productSales = line.lineTotal - discountShare;
    const deliveryShare = deliveryShares[index] ?? 0;
    const courierShare = courierShares[index] ?? 0;
    const overheadShare = overheadShares[index] ?? 0;
    const productCost = line.costPrice === null ? null : line.costPrice * line.quantity;
    const actualProfit =
      productCost === null
        ? null
        : productSales + deliveryShare - courierShare - overheadShare - productCost;
    return {
      ...line,
      discountShare,
      productSales,
      deliveryShare,
      courierShare,
      deliveryNet: deliveryShare - courierShare,
      overheadShare,
      productCost,
      actualUnitCost:
        productCost === null || line.quantity === 0
          ? null
          : Math.round((productCost + courierShare + overheadShare) / line.quantity),
      unitProfit:
        actualProfit === null || line.quantity === 0
          ? null
          : Math.round(actualProfit / line.quantity),
      actualProfit,
    };
  });

  const productSales = lines.reduce((total, line) => total + line.productSales, 0);
  const productCost = correctionNeeded
    ? null
    : lines.reduce((total, line) => total + (line.productCost ?? 0), 0);
  const actualProfit = correctionNeeded
    ? null
    : productSales + input.deliveryFee - input.courierCost - input.overhead - (productCost ?? 0);

  return {
    lines,
    totalUnits,
    revenue: input.subtotal + input.deliveryFee - input.discount,
    productSales,
    deliveryFee: input.deliveryFee,
    courierCost: input.courierCost,
    deliveryNet: input.deliveryFee - input.courierCost,
    productCost,
    overhead: input.overhead,
    actualProfit,
    complete: !correctionNeeded,
    correctionNeeded,
    returned,
  };
}
