import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import {
  brands,
  customers,
  orderEvents,
  orderItems,
  orders,
  productVariants,
  products,
} from "../src/db/schema";
import { storeConfig } from "../store.config";

/**
 * The required-cost migration is an upgrade gate: it must name the table that
 * still has uncosted history instead of failing halfway through a deploy.
 */
let database: typeof import("../src/db");
const project = process.cwd();
let temporary: string;

const migration = () =>
  readFileSync(join(project, "src/db/migrations/0006_glorious_amazoness.sql"), "utf8")
    .split("--> statement-breakpoint")
    .map((statement) => statement.trim())
    .filter(Boolean);

async function runMigration() {
  for (const statement of migration())
    await database.db.execute(sql.raw(statement));
}

before(async () => {
  temporary = mkdtempSync(join(tmpdir(), "ttf-accounting-migration-"));
  process.chdir(temporary);
  delete process.env.DATABASE_URL;
  Object.assign(process.env, { NODE_ENV: "test" });
  database = await import("../src/db");
  await migrate(database.db, { migrationsFolder: join(project, "src/db/migrations") });
  // Model the old schema the migration has to upgrade.
  await database.db.execute(
    sql`ALTER TABLE "product_variants" ALTER COLUMN "cost_price" DROP NOT NULL`,
  );
  await database.db.execute(
    sql`ALTER TABLE "order_items" ALTER COLUMN "cost_price" DROP NOT NULL`,
  );

  const zone = storeConfig.checkout.deliveryZones[0];
  await database.db.insert(brands).values({
    id: "migration-brand",
    name: "Fixture House",
    slug: "migration-fixture-house",
    brandType: "local",
  });
  await database.db.insert(products).values({
    id: "migration-product",
    name: "Fixture Watch",
    slug: "migration-fixture-watch",
    brandId: "migration-brand",
    gender: "unisex",
    movement: "quartz",
  });
  await database.db.insert(productVariants).values({
    id: "migration-variant",
    productId: "migration-product",
    sku: "MIGRATION-1",
    price: 1_000,
    retailPrice: 1_000,
    costPrice: sql`null`,
    stockQuantity: 1,
  });
  await database.db.insert(customers).values({
    id: "migration-customer",
    name: "Fixture Customer",
    phone: "+8801712345678",
  });
  await database.db.insert(orders).values({
    id: "migration-order",
    orderNumber: "MIGRATION-1",
    customerId: "migration-customer",
    customerName: "Fixture Customer",
    customerPhone: "+8801712345678",
    shippingAddress: { line1: "Fixture Road", area: "Test", city: "Dhaka", zone_id: zone.id },
    deliveryZoneId: zone.id,
    deliveryFee: 0,
    subtotal: 1_000,
    total: 1_000,
    paymentMethod: "cod",
    status: "delivered",
  });
  await database.db.insert(orderItems).values({
    orderId: "migration-order",
    variantId: "migration-variant",
    productName: "Fixture Watch",
    variantLabel: "Default",
    brandName: "Fixture House",
    unitPrice: 1_000,
    quantity: 1,
    lineTotal: 1_000,
    costPrice: sql`null`,
  });
  await database.db.insert(orderEvents).values({
    orderId: "migration-order",
    type: "status_change",
    toStatus: "delivered",
    actor: "fixture-admin",
  });

  // Unsold and returned lines: a pending order can still be confirmed with the
  // option's cost, a cancelled line whose option was deleted has nothing left to
  // freeze, and a returned line nets to zero in the books either way.
  await database.db.insert(orders).values([
    {
      id: "migration-pending",
      orderNumber: "MIGRATION-2",
      customerId: "migration-customer",
      customerName: "Fixture Customer",
      customerPhone: "+8801712345678",
      shippingAddress: { line1: "Fixture Road", area: "Test", city: "Dhaka", zone_id: zone.id },
      deliveryZoneId: zone.id,
      deliveryFee: 0,
      subtotal: 1_000,
      total: 1_000,
      paymentMethod: "cod",
      status: "pending",
    },
    {
      id: "migration-cancelled",
      orderNumber: "MIGRATION-3",
      customerId: "migration-customer",
      customerName: "Fixture Customer",
      customerPhone: "+8801712345678",
      shippingAddress: { line1: "Fixture Road", area: "Test", city: "Dhaka", zone_id: zone.id },
      deliveryZoneId: zone.id,
      deliveryFee: 0,
      subtotal: 1_000,
      total: 1_000,
      paymentMethod: "cod",
      status: "cancelled",
    },
    {
      id: "migration-returned",
      orderNumber: "MIGRATION-4",
      customerId: "migration-customer",
      customerName: "Fixture Customer",
      customerPhone: "+8801712345678",
      shippingAddress: { line1: "Fixture Road", area: "Test", city: "Dhaka", zone_id: zone.id },
      deliveryZoneId: zone.id,
      deliveryFee: 0,
      subtotal: 1_000,
      total: 1_000,
      paymentMethod: "cod",
      status: "returned",
    },
  ]);
  await database.db.insert(orderItems).values([
    {
      orderId: "migration-pending",
      variantId: "migration-variant",
      productName: "Fixture Watch",
      variantLabel: "Default",
      brandName: "Fixture House",
      unitPrice: 1_000,
      quantity: 1,
      lineTotal: 1_000,
      costPrice: sql`null`,
    },
    {
      orderId: "migration-cancelled",
      variantId: null,
      productName: "Deleted Watch",
      variantLabel: "Gone",
      brandName: "Fixture House",
      unitPrice: 1_000,
      quantity: 1,
      lineTotal: 1_000,
      costPrice: sql`null`,
    },
    {
      orderId: "migration-returned",
      variantId: "migration-variant",
      productName: "Fixture Watch",
      variantLabel: "Default",
      brandName: "Fixture House",
      unitPrice: 1_000,
      quantity: 1,
      lineTotal: 1_000,
      costPrice: sql`null`,
    },
  ]);
});

after(async () => {
  await database?.closeDb();
  process.chdir(project);
  if (temporary) rmSync(temporary, { recursive: true, force: true });
});

test("the migration names an uncosted option before changing constraints", async () => {
  await assert.rejects(runMigration(), /product_variants rows still have no cost/);
});

test("the migration names uncosted delivered history before changing constraints", async () => {
  await database.db
    .update(productVariants)
    .set({ costPrice: 600 })
    .where(eq(productVariants.id, "migration-variant"));

  await assert.rejects(runMigration(), /delivered order_items rows still have no cost/);
});

test("after correction the migration requires both costs and fills returned and unsold lines", async () => {
  await database.db.execute(
    sql`UPDATE "order_items" SET "cost_price" = 600 WHERE "order_id" = 'migration-order'`,
  );
  await runMigration();

  const backfilled = await database.db
    .select({ orderId: orderItems.orderId, costPrice: orderItems.costPrice })
    .from(orderItems)
    .where(
      sql`${orderItems.orderId} IN ('migration-pending', 'migration-cancelled', 'migration-returned')`,
    )
    .orderBy(orderItems.orderId);
  assert.deepEqual(backfilled, [
    { orderId: "migration-cancelled", costPrice: 0 },
    { orderId: "migration-pending", costPrice: 600 },
    { orderId: "migration-returned", costPrice: 600 },
  ]);

  await assert.rejects(
    database.db
      .update(orderItems)
      .set({ costPrice: sql`null` })
      .where(eq(orderItems.orderId, "migration-order")),
  );
  await assert.rejects(
    database.db
      .update(productVariants)
      .set({ costPrice: sql`null` })
      .where(eq(productVariants.id, "migration-variant")),
  );
});
