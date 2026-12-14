/**
 * Gross margin from frozen order-line costs. This is an operational view of
 * what a watch and an order earned; it is never posted to the ledger, where
 * cost of goods and trading profit stay authoritative.
 */

export type MarginLineInput = {
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  /** Frozen at confirmation. Null means the margin is unknown, never zero. */
  costPrice: number | null;
};

export type OrderMarginLine = MarginLineInput & {
  lineCost: number | null;
  unitMargin: number | null;
  lineMargin: number | null;
};

export type OrderMargin = {
  lines: OrderMarginLine[];
  /** All line revenue before delivery fee and discount. */
  revenue: number;
  /** Revenue on lines whose frozen cost is known. */
  knownRevenue: number;
  /** Frozen cost on known lines. */
  knownCost: number;
  /** Known revenue minus known cost; excludes unknown lines. */
  knownGrossMargin: number;
  totalUnits: number;
  unknownUnits: number;
  unknownLines: number;
  hasUnknownCost: boolean;
  returned: boolean;
};

/**
 * A returned order has already had both its sale and its cost reversed, so its
 * margin is zero rather than the nominal margin of the original lines.
 */
export function calculateOrderMargin(
  items: readonly MarginLineInput[],
  options: { returned?: boolean } = {},
): OrderMargin {
  const lines = items.map((item): OrderMarginLine => {
    const lineCost = item.costPrice === null ? null : item.costPrice * item.quantity;
    return {
      ...item,
      lineCost,
      unitMargin: item.costPrice === null ? null : item.unitPrice - item.costPrice,
      lineMargin: lineCost === null ? null : item.lineTotal - lineCost,
    };
  });

  const known = lines.filter((line): line is OrderMarginLine & { lineCost: number; lineMargin: number } => line.lineCost !== null);
  const revenue = lines.reduce((total, line) => total + line.lineTotal, 0);
  const knownRevenue = known.reduce((total, line) => total + line.lineTotal, 0);
  const knownCost = known.reduce((total, line) => total + line.lineCost, 0);
  const unknownLines = lines.filter((line) => line.lineCost === null);
  const returned = options.returned === true;

  return {
    lines,
    revenue: returned ? 0 : revenue,
    knownRevenue: returned ? 0 : knownRevenue,
    knownCost: returned ? 0 : knownCost,
    knownGrossMargin: returned ? 0 : knownRevenue - knownCost,
    totalUnits: lines.reduce((total, line) => total + line.quantity, 0),
    unknownUnits: unknownLines.reduce((total, line) => total + line.quantity, 0),
    unknownLines: unknownLines.length,
    hasUnknownCost: unknownLines.length > 0,
    returned,
  };
}
