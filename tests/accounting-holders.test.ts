import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { isNull, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { capitalHolders, ledgerEntries, moneyAccounts, settings } from "../src/db/schema";
import {
  OWNERSHIP_TOTAL_BP,
  ownershipProblem,
  splitByProfitShare,
} from "../src/lib/accounting/distribution";
import {
  distributionInputSchema,
  holderMovementInputSchema,
  holdersInputSchema,
} from "../src/lib/accounting/schema";

let database: typeof import("../src/db");
let ledger: typeof import("../src/lib/accounting/ledger");
const project = process.cwd();
let temporary: string;

const CASH = "holder-cash";
const BKASH = "holder-bkash";
const period = { from: "2026-05-01", to: "2026-05-31" };

before(async () => {
  temporary = mkdtempSync(join(tmpdir(), "ttf-accounting-holders-"));
  process.chdir(temporary);
  delete process.env.DATABASE_URL;
  Object.assign(process.env, { NODE_ENV: "test" });
  database = await import("../src/db");
  ledger = await import("../src/lib/accounting/ledger");
  await migrate(database.db, { migrationsFolder: join(project, "src/db/migrations") });
  await database.db.insert(moneyAccounts).values([
    { id: CASH, name: "Counter cash", kind: "cash" },
    { id: BKASH, name: "bKash", kind: "bkash" },
  ]);
});

beforeEach(async () => {
  await database.db.delete(ledgerEntries).where(sql`${ledgerEntries.reversesId} is not null`);
  await database.db.delete(ledgerEntries).where(isNull(ledgerEntries.reversesId));
  await database.db.delete(capitalHolders);
  await database.db.delete(settings);
});

after(async () => {
  await database?.closeDb();
  process.chdir(project);
  if (temporary) rmSync(temporary, { recursive: true, force: true });
});

async function holder(name: string, ownershipBp: number, profitShareBp: number, isActive = true) {
  const [row] = await database.db
    .insert(capitalHolders)
    .values({ name, ownershipBp, profitShareBp, isActive })
    .returning();
  return row;
}

const sum = (parts: { amount: number }[]) => parts.reduce((total, part) => total + part.amount, 0);

test("splitting by profit share always adds up exactly, however awkward the shares", () => {
  const thirds = ["a", "b", "c"].map((id) => ({ id, profitShareBp: 10_000 }));
  for (const total of [1, 2, 100, 99_999]) {
    const parts = splitByProfitShare(total, thirds);
    assert.equal(sum(parts), total, `${total} across thirds`);
    assert.ok(Math.max(...parts.map((part) => part.amount)) - Math.min(...parts.map((part) => part.amount)) <= 1);
  }

  const sevenths = Array.from({ length: 7 }, (_, index) => ({ id: `holder-${index}`, profitShareBp: 1 }));
  assert.equal(sum(splitByProfitShare(7, sevenths)), 7);
  assert.deepEqual(splitByProfitShare(7, sevenths).map((part) => part.amount), [1, 1, 1, 1, 1, 1, 1]);

  const uneven = [
    { id: "a", profitShareBp: 5_000 },
    { id: "b", profitShareBp: 3_000 },
    { id: "c", profitShareBp: 2_000 },
  ];
  assert.equal(sum(splitByProfitShare(101, uneven)), 101);

  // Shares are normalised by their sum, so a store whose profit shares total
  // 99.99% still distributes the whole amount rather than losing a taka.
  const almost = [
    { id: "a", profitShareBp: 3_333 },
    { id: "b", profitShareBp: 3_333 },
    { id: "c", profitShareBp: 3_333 },
  ];
  assert.equal(sum(splitByProfitShare(100, almost)), 100);

  assert.throws(() => splitByProfitShare(0, thirds));
  assert.throws(() => splitByProfitShare(100, []));
  assert.throws(() => splitByProfitShare(100, thirds.map((row) => ({ ...row, profitShareBp: 0 }))));
});

test("active ownership must total exactly 100% and profit share never counts towards it", () => {
  assert.equal(OWNERSHIP_TOTAL_BP, 10_000);
  assert.equal(ownershipProblem([{ isActive: true, ownershipBp: 10_000 }]), null);
  assert.equal(
    ownershipProblem([
      { isActive: true, ownershipBp: 6_000 },
      { isActive: true, ownershipBp: 4_000 },
    ]),
    null,
  );
  assert.equal(
    ownershipProblem([
      { isActive: true, ownershipBp: 6_000 },
      { isActive: false, ownershipBp: 4_000 },
    ]),
    "The active holders' ownership shares must total 100% (10000 basis points); this would total 6000 basis points.",
  );
  assert.match(
    ownershipProblem([
      { isActive: true, ownershipBp: 6_000 },
      { isActive: true, ownershipBp: 3_999 },
    ])!,
    /would total 9999 basis points/,
  );
  assert.match(ownershipProblem([{ isActive: false, ownershipBp: 10_000 }])!, /At least one holder/);

  // A holder may own 100% but take 1% of profit: the two numbers are unrelated.
  const profitShareOnly = holdersInputSchema.safeParse([
    { name: "Solo owner", ownershipBp: 10_000, profitShareBp: 1, isActive: true },
  ]);
  assert.equal(profitShareOnly.success, true);
});

test("one distribution writes a visible row per holder sharing one group id", async () => {
  const owner = await holder("Owner", 6_000, 7_000);
  const partner = await holder("Partner", 4_000, 3_000);
  const holders = [owner, partner].map((row) => ({ id: row.id, profitShareBp: row.profitShareBp }));

  await ledger.postEntry({
    occurredAt: "2026-05-02",
    kind: "capital_contribution",
    direction: "in",
    amount: 50_000,
    moneyAccountId: CASH,
    holderId: owner.id,
    actor: "fixture-admin",
  });
  await ledger.postEntry({
    occurredAt: "2026-05-02",
    kind: "capital_contribution",
    direction: "in",
    amount: 20_000,
    moneyAccountId: BKASH,
    holderId: partner.id,
    actor: "fixture-admin",
  });
  await ledger.postEntry({
    occurredAt: "2026-05-03",
    kind: "drawing",
    direction: "out",
    amount: 5_000,
    moneyAccountId: CASH,
    holderId: owner.id,
    actor: "fixture-admin",
  });
  await ledger.postEntry({
    occurredAt: "2026-05-10",
    kind: "sale_collection",
    direction: "in",
    amount: 100_000,
    moneyAccountId: CASH,
    actor: "fixture-admin",
  });
  await ledger.postEntry({
    occurredAt: "2026-05-11",
    kind: "expense",
    direction: "out",
    amount: 10_000,
    moneyAccountId: BKASH,
    actor: "fixture-admin",
  });

  const parts = splitByProfitShare(9_000, holders);
  assert.deepEqual(parts, [
    { holderId: owner.id, amount: 6_300 },
    { holderId: partner.id, amount: 2_700 },
  ]);
  const distribution = await ledger.postDistribution({
    occurredAt: "2026-05-20",
    moneyAccountId: CASH,
    total: 9_000,
    allocations: parts,
    actor: "fixture-admin",
  });
  assert.equal(distribution.entries.length, 2);
  assert.ok(distribution.entries.every((entry) => entry.groupId === distribution.groupId));
  assert.ok(distribution.entries.every((entry) => entry.kind === "profit_distribution"));

  const ownerEntries = await ledger.listEntries({ holderId: owner.id });
  const ownerDistribution = ownerEntries.entries.filter((entry) => entry.groupId === distribution.groupId);
  assert.equal(ownerDistribution.length, 1);
  assert.equal(ownerDistribution[0].amount, 6_300);
  const partnerEntries = await ledger.listEntries({ holderId: partner.id });
  assert.equal(
    partnerEntries.entries.filter((entry) => entry.groupId === distribution.groupId)[0].amount,
    2_700,
  );

  const [ownerPosition, partnerPosition] = await Promise.all([
    ledger.getHolderPosition(owner.id),
    ledger.getHolderPosition(partner.id),
  ]);
  assert.equal(ownerPosition!.contributions, 50_000);
  assert.equal(ownerPosition!.drawings, 5_000);
  assert.equal(ownerPosition!.distributions, 6_300);
  assert.equal(ownerPosition!.capital, 38_700);
  assert.equal(partnerPosition!.contributions, 20_000);
  assert.equal(partnerPosition!.drawings, 0);
  assert.equal(partnerPosition!.distributions, 2_700);
  assert.equal(partnerPosition!.capital, 17_300);

  const totals = await ledger.getPeriodTotals(period);
  assert.equal(totals.tradingProfit, 90_000, "distributions and capital never move profit");
  assert.equal(ownerPosition!.retainedProfit, 81_000);
  assert.equal(ownerPosition!.profitShareOfRetained, 56_700);
  assert.equal(partnerPosition!.profitShareOfRetained, 24_300);
  assert.deepEqual(await ledger.getLifetimeProfit(), {
    tradingProfit: 90_000,
    distributions: 9_000,
    retainedProfit: 81_000,
  });
});

test("a holder's retained-profit share moves with profit but writes no entries", async () => {
  const owner = await holder("Solo owner", 10_000, 10_000);
  await ledger.postEntry({
    occurredAt: "2026-05-05",
    kind: "sale_collection",
    direction: "in",
    amount: 1_000,
    moneyAccountId: CASH,
    actor: "fixture-admin",
  });

  const before = await database.db.select().from(ledgerEntries);
  assert.equal((await ledger.getHolderPosition(owner.id))!.profitShareOfRetained, 1_000);
  assert.equal((await database.db.select().from(ledgerEntries)).length, before.length);

  await ledger.postEntry({
    occurredAt: "2026-05-06",
    kind: "expense",
    direction: "out",
    amount: 400,
    moneyAccountId: CASH,
    actor: "fixture-admin",
  });
  assert.equal((await ledger.getHolderPosition(owner.id))!.profitShareOfRetained, 600);
  assert.equal((await database.db.select().from(ledgerEntries)).length, before.length + 1);
});

test("distribution parts, duplicates and inactive holders are refused", async () => {
  const first = await holder("First", 5_000, 5_000);
  const second = await holder("Second", 5_000, 5_000);
  const inactive = await holder("Former", 0, 0, false);

  await ledger.postEntry({
    occurredAt: "2026-05-01",
    kind: "sale_collection",
    direction: "in",
    amount: 1_000,
    moneyAccountId: CASH,
    actor: "fixture-admin",
  });

  const post = (allocations: { holderId: string; amount: number }[], total: number) =>
    ledger.postDistribution({ occurredAt: "2026-05-20", moneyAccountId: CASH, total, allocations, actor: "fixture-admin" });

  await assert.rejects(post([{ holderId: first.id, amount: 100 }], 99), /add up/i);
  await assert.rejects(
    post(
      [
        { holderId: first.id, amount: 50 },
        { holderId: first.id, amount: 50 },
      ],
      100,
    ),
    /only once/i,
  );
  await assert.rejects(post([{ holderId: inactive.id, amount: 100 }], 100), /active/i);

  const zero = await post(
    [
      { holderId: first.id, amount: 100 },
      { holderId: second.id, amount: 0 },
    ],
    100,
  );
  assert.equal(zero.entries.length, 1, "a zero part creates no row but still counts toward the total");
});

test("holder and movement inputs are validated on the server, not only in the form", () => {
  assert.equal(holdersInputSchema.safeParse([]).success, false);
  assert.equal(
    holdersInputSchema.safeParse([{ name: "", ownershipBp: 10_000, profitShareBp: 10_000, isActive: true }]).success,
    false,
  );
  assert.equal(
    holdersInputSchema.safeParse([{ name: "Owner", ownershipBp: 10_001, profitShareBp: 10_000, isActive: true }]).success,
    false,
  );
  assert.equal(
    holdersInputSchema.safeParse([{ name: "Owner", ownershipBp: -1, profitShareBp: 10_000, isActive: true }]).success,
    false,
  );
  assert.equal(
    holderMovementInputSchema.safeParse({ occurredAt: "2026-05-01", moneyAccountId: CASH, amount: 0 }).success,
    false,
  );
  assert.equal(
    distributionInputSchema.safeParse({
      occurredAt: "2026-05-01",
      moneyAccountId: CASH,
      total: 100,
      allocations: [{ holderId: "holder-id", amount: 1.5 }],
    }).success,
    false,
  );
});

test("a distribution cannot pay out more than retained profit as of its date", async () => {
  const owner = await holder("Owner", 10_000, 10_000);
  await ledger.postEntry({
    occurredAt: "2026-05-05",
    kind: "sale_collection",
    direction: "in",
    amount: 5_000,
    moneyAccountId: CASH,
    actor: "fixture-admin",
  });

  const before = await database.db.select().from(ledgerEntries);
  await assert.rejects(
    ledger.postDistribution({
      occurredAt: "2026-05-20",
      moneyAccountId: CASH,
      total: 5_001,
      allocations: [{ holderId: owner.id, amount: 5_001 }],
      actor: "fixture-admin",
    }),
    /available retained profit of .*5,000/,
  );
  assert.equal((await database.db.select().from(ledgerEntries)).length, before.length, "a refused distribution writes no rows");

  const exact = await ledger.postDistribution({
    occurredAt: "2026-05-20",
    moneyAccountId: CASH,
    total: 5_000,
    allocations: [{ holderId: owner.id, amount: 5_000 }],
    actor: "fixture-admin",
  });
  assert.equal(exact.entries.length, 1);
  assert.equal(await ledger.getRetainedProfit("2026-05-20"), 0, "paying exactly the available profit leaves nothing");
});

test("a backdated distribution is judged against the profit available then", async () => {
  const owner = await holder("Owner", 10_000, 10_000);
  await ledger.postEntry({
    occurredAt: "2026-05-05",
    kind: "sale_collection",
    direction: "in",
    amount: 1_000,
    moneyAccountId: CASH,
    actor: "fixture-admin",
  });
  await ledger.postEntry({
    occurredAt: "2026-05-25",
    kind: "expense",
    direction: "out",
    amount: 500,
    moneyAccountId: CASH,
    actor: "fixture-admin",
  });

  await assert.rejects(
    ledger.postDistribution({
      occurredAt: "2026-05-20",
      moneyAccountId: CASH,
      total: 1_001,
      allocations: [{ holderId: owner.id, amount: 1_001 }],
      actor: "fixture-admin",
    }),
    /cannot exceed/,
  );

  const earlier = await ledger.postDistribution({
    occurredAt: "2026-05-20",
    moneyAccountId: CASH,
    total: 1_000,
    allocations: [{ holderId: owner.id, amount: 1_000 }],
    actor: "fixture-admin",
  });
  assert.equal(earlier.entries.length, 1, "the later expense does not change what was available on 20 May");
});

test("a shop with no retained profit cannot distribute", async () => {
  const owner = await holder("Owner", 10_000, 10_000);
  await ledger.postEntry({
    occurredAt: "2026-05-05",
    kind: "sale_collection",
    direction: "in",
    amount: 1_000,
    moneyAccountId: CASH,
    actor: "fixture-admin",
  });
  await ledger.postEntry({
    occurredAt: "2026-05-06",
    kind: "expense",
    direction: "out",
    amount: 1_000,
    moneyAccountId: CASH,
    actor: "fixture-admin",
  });

  const before = await database.db.select().from(ledgerEntries);
  await assert.rejects(
    ledger.postDistribution({
      occurredAt: "2026-05-20",
      moneyAccountId: CASH,
      total: 1,
      allocations: [{ holderId: owner.id, amount: 1 }],
      actor: "fixture-admin",
    }),
    /cannot exceed/,
  );
  assert.equal((await database.db.select().from(ledgerEntries)).length, before.length);
});
