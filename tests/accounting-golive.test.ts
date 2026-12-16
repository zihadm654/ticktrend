import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { eq, isNull, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { capitalHolders, holderProfitShares, ledgerEntries, moneyAccounts, settings } from "../src/db/schema";
import { OPENING_CAPITAL_GROUP } from "../src/lib/accounting/constants";

let database: typeof import("../src/db");
let ledger: typeof import("../src/lib/accounting/ledger");
let settingsModule: typeof import("../src/lib/accounting/settings");
const project = process.cwd();
let temporary: string;

const CASH = "golive-cash";
const BKASH = "golive-bkash";
const OWNER = "golive-owner";
const PARTNER = "golive-partner";
const GO_LIVE = "2026-06-01";

before(async () => {
  temporary = mkdtempSync(join(tmpdir(), "ttf-accounting-golive-"));
  process.chdir(temporary);
  delete process.env.DATABASE_URL;
  Object.assign(process.env, { NODE_ENV: "test" });
  database = await import("../src/db");
  ledger = await import("../src/lib/accounting/ledger");
  settingsModule = await import("../src/lib/accounting/settings");
  await migrate(database.db, { migrationsFolder: join(project, "src/db/migrations") });
  await database.db.insert(moneyAccounts).values([
    { id: CASH, name: "Counter cash", kind: "cash" },
    { id: BKASH, name: "bKash", kind: "bkash" },
  ]);
  await database.db.insert(capitalHolders).values([
    { id: OWNER, name: "Owner", ownershipBp: 6_000, profitShareBp: 6_000 },
    { id: PARTNER, name: "Partner", ownershipBp: 4_000, profitShareBp: 4_000 },
  ]);
});

beforeEach(async () => {
  await database.db.delete(ledgerEntries).where(sql`${ledgerEntries.reversesId} is not null`);
  await database.db.delete(ledgerEntries).where(isNull(ledgerEntries.reversesId));
  await database.db.delete(holderProfitShares);
  await database.db.delete(settings);
});

after(async () => {
  await database?.closeDb();
  process.chdir(project);
  if (temporary) rmSync(temporary, { recursive: true, force: true });
});

const setup = (overrides: Record<string, unknown> = {}) => ({
  goLiveDate: GO_LIVE,
  openingStock: 0,
  balances: [
    { moneyAccountId: CASH, amount: 30_000 },
    { moneyAccountId: BKASH, amount: 12_000 },
  ],
  capital: [
    { holderId: OWNER, amount: 30_000 },
    { holderId: PARTNER, amount: 12_000 },
  ],
  actor: "fixture-admin",
  ...overrides,
});

test("starting the books writes the date and both sides of the opening position", async () => {
  const result = await ledger.startBooks(setup());
  assert.equal(result.goLiveDate, GO_LIVE);
  assert.equal(result.entries.length, 4);
  assert.ok(result.entries.every((entry) => entry.occurredAt === GO_LIVE));
  assert.equal(await settingsModule.getGoLiveDate(), GO_LIVE);

  const balances = await ledger.getAccountBalances();
  assert.equal(balances.find((account) => account.id === CASH)!.balance, 30_000);
  assert.equal(balances.find((account) => account.id === BKASH)!.balance, 12_000);

  const owner = await ledger.getHolderPosition(OWNER);
  assert.equal(owner!.openingContribution, 30_000);
  assert.equal(owner!.contributions, 30_000);
  assert.equal(owner!.capital, 30_000);
  assert.equal(owner!.retainedProfit, 0);
  const partner = await ledger.getHolderPosition(PARTNER);
  assert.equal(partner!.openingContribution, 12_000);

  const capitalRows = result.entries.filter((entry) => entry.kind === "opening_capital");
  assert.equal(capitalRows.length, 2);
  assert.ok(capitalRows.every((entry) => entry.affectsCash === false));
  assert.ok(capitalRows.every((entry) => entry.groupId === OPENING_CAPITAL_GROUP));
  assert.equal((await ledger.getPeriodTotals({ from: GO_LIVE, to: GO_LIVE })).tradingProfit, 0);
  const shares = await database.db.select().from(holderProfitShares);
  assert.equal(shares.length, 2, "every holder gets a defined starting share");
  assert.ok(shares.every((share) => share.effectiveFrom === GO_LIVE));
  assert.deepEqual(
    shares.map((share) => [share.holderId, share.profitShareBp]).sort(),
    [
      [OWNER, 6_000],
      [PARTNER, 4_000],
    ].sort(),
  );
});

test("opening stock is written at go-live as a non-cash asset", async () => {
  const result = await ledger.startBooks(setup({ openingStock: 45_000 }));
  const stock = result.entries.find((entry) => entry.kind === "opening_stock");
  assert.ok(stock);
  assert.equal(stock.occurredAt, GO_LIVE);
  assert.equal(stock.direction, "in");
  assert.equal(stock.amount, 45_000);
  assert.equal(stock.affectsCash, false);
  assert.equal(await ledger.getLedgerStockValue(), 45_000);
  assert.equal((await ledger.getAccountBalances()).find((account) => account.id === CASH)!.balance, 30_000);
});

test("the setup cannot be saved twice, so opening balances are never duplicated", async () => {
  await ledger.startBooks(setup());
  const before = await database.db.select().from(ledgerEntries);
  await assert.rejects(ledger.startBooks(setup()), /already started/i);
  assert.equal((await database.db.select().from(ledgerEntries)).length, before.length);
});

test("no entry may be dated before the books begin, but the go-live day itself works", async () => {
  await ledger.startBooks(setup());
  await assert.rejects(
    ledger.postEntry({
      occurredAt: "2026-05-31",
      kind: "expense",
      direction: "out",
      amount: 100,
      moneyAccountId: CASH,
      actor: "fixture-admin",
    }),
    /before the books began/i,
  );
  await ledger.postEntry({
    occurredAt: GO_LIVE,
    kind: "expense",
    direction: "out",
    amount: 100,
    moneyAccountId: CASH,
    actor: "fixture-admin",
  });
});

test("the go-live date can move only while the ledger is still empty", async () => {
  await ledger.startBooks(setup({ balances: [], capital: [] }));
  assert.equal((await database.db.select().from(ledgerEntries)).length, 0);
  assert.equal(await ledger.moveGoLiveDate("2026-06-03"), "2026-06-03");
  assert.equal(await settingsModule.getGoLiveDate(), "2026-06-03");
  const shares = await database.db.select().from(holderProfitShares);
  assert.equal(shares.length, 2);
  assert.ok(shares.every((share) => share.effectiveFrom === "2026-06-03"), "initial shares move with the empty books");

  await ledger.postEntry({
    occurredAt: "2026-06-03",
    kind: "expense",
    direction: "out",
    amount: 100,
    moneyAccountId: CASH,
    actor: "fixture-admin",
  });
  await assert.rejects(ledger.moveGoLiveDate("2026-06-02"), /cannot move/i);
  assert.equal(await settingsModule.getGoLiveDate(), "2026-06-03");
});

test("negative starting cash is an opening movement out, and zero lines write nothing", async () => {
  await ledger.startBooks(
    setup({
      balances: [
        { moneyAccountId: CASH, amount: -5_000 },
        { moneyAccountId: BKASH, amount: 0 },
      ],
      capital: [],
    }),
  );
  assert.equal((await ledger.getAccountBalances()).find((account) => account.id === CASH)!.balance, -5_000);
  const rows = await database.db
    .select()
    .from(ledgerEntries)
    .where(eq(ledgerEntries.kind, "opening_balance"));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].direction, "out");
  assert.equal(rows[0].amount, 5_000);
});

test("duplicate accounts, unknown accounts and unknown holders are refused", async () => {
  await assert.rejects(
    ledger.startBooks(
      setup({
        balances: [
          { moneyAccountId: CASH, amount: 10 },
          { moneyAccountId: CASH, amount: 20 },
        ],
      }),
    ),
    /only once/i,
  );
  await assert.rejects(
    ledger.startBooks(setup({ balances: [{ moneyAccountId: "missing", amount: 10 }] })),
    /not found/i,
  );
  await assert.rejects(
    ledger.startBooks(setup({ capital: [{ holderId: "missing", amount: 10 }] })),
    /holder not found/i,
  );
  assert.equal((await database.db.select().from(settings)).length, 0);
  assert.equal((await database.db.select().from(ledgerEntries)).length, 0);
});
