import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateOrderMargin } from "../src/lib/accounting/margins";

const line = (overrides: Partial<Parameters<typeof calculateOrderMargin>[0][number]> = {}) => ({
  quantity: 1,
  unitPrice: 1_000,
  lineTotal: 1_000,
  costPrice: 600,
  ...overrides,
});

test("a known line reports unit and line gross margin from frozen cost", () => {
  const margin = calculateOrderMargin([line({ quantity: 2, lineTotal: 2_000 })]);

  assert.equal(margin.revenue, 2_000);
  assert.equal(margin.knownRevenue, 2_000);
  assert.equal(margin.knownCost, 1_200);
  assert.equal(margin.knownGrossMargin, 800);
  assert.equal(margin.totalUnits, 2);
  assert.equal(margin.unknownUnits, 0);
  assert.equal(margin.hasUnknownCost, false);
  assert.equal(margin.lines[0].unitMargin, 400);
  assert.equal(margin.lines[0].lineMargin, 800);
});

test("an unknown line is marked unknown and excluded from known margin", () => {
  const margin = calculateOrderMargin([line({ costPrice: null })]);

  assert.equal(margin.revenue, 1_000);
  assert.equal(margin.knownRevenue, 0);
  assert.equal(margin.knownCost, 0);
  assert.equal(margin.knownGrossMargin, 0);
  assert.equal(margin.unknownUnits, 1);
  assert.equal(margin.unknownLines, 1);
  assert.equal(margin.hasUnknownCost, true);
  assert.equal(margin.lines[0].lineCost, null);
  assert.equal(margin.lines[0].lineMargin, null);
});

test("a mixed order reports known margin and unknown units separately", () => {
  const margin = calculateOrderMargin([
    line({ quantity: 2, lineTotal: 2_000 }),
    line({ quantity: 3, unitPrice: 700, lineTotal: 2_100, costPrice: null }),
  ]);

  assert.equal(margin.revenue, 4_100);
  assert.equal(margin.knownRevenue, 2_000);
  assert.equal(margin.knownCost, 1_200);
  assert.equal(margin.knownGrossMargin, 800);
  assert.equal(margin.totalUnits, 5);
  assert.equal(margin.unknownUnits, 3);
  assert.equal(margin.unknownLines, 1);
  assert.equal(margin.hasUnknownCost, true);
});

test("a returned order reports zero margin even when its lines had a cost", () => {
  const margin = calculateOrderMargin([line({ quantity: 2, lineTotal: 2_000 })], { returned: true });

  assert.equal(margin.returned, true);
  assert.equal(margin.revenue, 0);
  assert.equal(margin.knownRevenue, 0);
  assert.equal(margin.knownCost, 0);
  assert.equal(margin.knownGrossMargin, 0);
});
