import "./load-env";
import { and, eq, sql } from "drizzle-orm";
import { hashPassword } from "better-auth/crypto";
import { db, closeDb, type DbTransaction } from "@/db";
import { account, banners, brands, capitalHolders, collections, coupons, customers, expenseCategories, features, homepageSections, ledgerEntries, moneyAccounts, orderEvents, orderItems, orders, productFeatures, productImages, products, productVariants, reviews, settings, staticPages, user, type OrderStatus } from "./schema";
import { createId } from "@/lib/id";
import { env } from "@/lib/env";
import { formatMoney } from "@/lib/money";
import { normalizePhone } from "@/lib/phone";
import { slugify } from "@/lib/slug";
import { nextOrderNumber } from "@/lib/order-number";
import { defaultMoneyAccounts } from "@/lib/accounting/accounts";
import { isAccountingEnabled } from "@/lib/accounting/availability";
import { OPENING_CAPITAL_GROUP } from "@/lib/accounting/constants";
import { splitByProfitShare } from "@/lib/accounting/distribution";
import { postEntryInTransaction } from "@/lib/accounting/ledger";
import { reconcileOrderBooksInTransaction } from "@/lib/accounting/orders";
import { ensureInitialShares } from "@/lib/accounting/shares";
import { GO_LIVE_SETTING_KEY } from "@/lib/accounting/settings";
import { ADMIN_TIME_ZONE } from "@/lib/admin/format";
import { transitionOrderInTransaction } from "@/lib/orders/transitions";
import { storeConfig } from "../../store.config";
import { demoBrands, demoFeatures, demoMoney, demoProducts, demoSeedKey } from "./seed-data";

const hour = 60 * 60 * 1000;
const ago = (now: Date, hours: number) => new Date(now.getTime() - hours * hour);
const dates = (date: Date) => ({ createdAt: date, updatedAt: date });

async function seeded(tx: DbTransaction, key: string) {
  return (await tx.select({ key: settings.key }).from(settings).where(eq(settings.key, key))).length > 0;
}
async function markSeeded(tx: DbTransaction, key: string, now: Date) {
  await tx.insert(settings).values({ key, value: { version: 1, seededAt: now.toISOString() } }).onConflictDoNothing();
}

async function seedAdmin(tx: DbTransaction) {
  const email = env.ADMIN_EMAIL.toLowerCase();
  const [existing] = await tx.select().from(user).where(eq(user.email, email));
  if (existing) return existing.id; // Never reset a password, role, or account edited by its owner.
  const id = createId();
  await tx.insert(user).values({ id, name: "Store Admin", email, emailVerified: true, role: "admin" });
  await tx.insert(account).values({
    id: createId(), userId: id, accountId: id, providerId: "credential",
    password: await hashPassword(env.ADMIN_PASSWORD),
  });
  return id;
}

async function seedCatalog(tx: DbTransaction, now: Date) {
  for (const [index, brand] of demoBrands.entries()) {
    const slug = slugify(brand.name);
    await tx.insert(brands).values({
      name: brand.name, slug, brandType: brand.brandType,
      logoUrl: `/seed/brand-${slug}.svg`, heroImageUrl: `/seed/brand-${slug}-hero.svg`,
      description: `${brand.name} is an invented ${brand.brandType} watch house in the ${storeConfig.store.name} demo catalog. Its models are fictional, assembled around familiar case shapes and movements.`,
      isFeatured: index % 2 === 0, sortOrder: index, ...dates(ago(now, 100 * 24)),
    }).onConflictDoNothing();
  }
  await tx.insert(features).values(demoFeatures).onConflictDoNothing();
  const brandRows = await tx.select().from(brands);
  const featureRows = await tx.select().from(features);
  const brandIds = new Map(brandRows.map((brand) => [brand.slug, brand.id]));
  const featureIds = new Map(featureRows.map((feature) => [feature.slug, feature.id]));

  for (const product of demoProducts) {
    const { index } = product;
    const createdAt = ago(now, index < 30 ? (90 - index) * 24 : (40 - index) * 24);
    const [inserted] = await tx.insert(products).values({
      name: product.name, slug: product.slug, brandId: brandIds.get(slugify(product.brand.name))!,
      collectionName: product.collectionName,
      description: `## ${product.name}\n\nA fictional ${product.brand.name} watch: a ${product.caseSizeMm} mm case and ${product.movement} movement. Sold as ${product.condition === "new" ? "new stock" : product.condition.replace("_", " ")}.\n\nThis fictional product demonstrates the catalog, grouped features and option selector. Watch artwork is an original generated placeholder, not a photograph of a commercial product.`,
      gender: product.gender, condition: product.condition, movement: product.movement,
      style: product.style, caseSizeMm: product.caseSizeMm, caseMaterial: product.caseMaterial,
      strapType: product.strapType, glass: product.glass, waterResistanceM: product.waterResistanceM,
      dialColor: product.dialColor, referenceNo: product.referenceNo, warrantyMonths: product.warrantyMonths,
      launchYear: now.getUTCFullYear() - index % 4, countryOfOrigin: product.countryOfOrigin,
      groundShippingOnly: false, isFeatured: index % 3 === 0,
      meta: { demo: true }, ...dates(createdAt),
    }).onConflictDoNothing().returning();
    // A natural-key collision belongs to an existing catalog owner. Leave it intact.
    if (!inserted) continue;
    for (const [optionIndex, optionLabel] of product.optionLabels.entries()) {
      const retailWhole = 3500 + index * 250 + optionIndex * 400;
      const saleWhole = index % 4 === 0 ? retailWhole : Number(BigInt(retailWhole) * BigInt(60 + index % 4 * 5) / 100n);
      await tx.insert(productVariants).values({
        productId: inserted.id, sku: `DEMO-${product.slug.toUpperCase()}-${optionIndex + 1}`,
        optionLabel,
        retailPrice: demoMoney(retailWhole), price: demoMoney(saleWhole), costPrice: demoMoney(Number(BigInt(saleWhole) * 55n / 100n)),
        stockQuantity: index === 38 ? 0 : index === 39 ? storeConfig.catalog.lowStockThreshold : 30 + storeConfig.catalog.lowStockThreshold + index % 8,
        lowStockOverride: index === 37 ? storeConfig.catalog.lowStockThreshold + 1 : null,
        isDefault: optionIndex === 0, ...dates(createdAt),
      });
    }
    await tx.insert(productImages).values([
      { productId: inserted.id, url: product.imageUrl, alt: `${product.brand.name} ${product.name} illustrated demo watch`, sortOrder: 0, ...dates(createdAt) },
      { productId: inserted.id, url: product.hoverImageUrl, alt: `${product.name} illustrated watch detail`, sortOrder: 1, ...dates(createdAt) },
    ]);
    // One feature from each group, so every product is reachable from every filter panel.
    await tx.insert(productFeatures).values(product.featureSlugs.map((slug) => ({
      productId: inserted.id, featureId: featureIds.get(slug)!, ...dates(createdAt),
    })));
  }
}

async function seedMerchandising(tx: DbTransaction, now: Date) {
  await tx.insert(collections).values([
    { name: "Men", slug: "men", description: "Field, diver and everyday watches sized for larger wrists.", filterJson: { gender: ["men"] }, sortOrder: 0, heroImageUrl: "/seed/men.svg" },
    { name: "Women", slug: "women", description: "Slim cases, dress dials and bracelets from our invented houses.", filterJson: { gender: ["women"] }, sortOrder: 1, heroImageUrl: "/seed/women.svg" },
    { name: "Automatic", slug: "automatic", description: "Self-winding movements with sweeping seconds.", filterJson: { movement: ["automatic"] }, sortOrder: 2, heroImageUrl: "/seed/automatic.svg" },
    { name: "Deals", slug: "deals", description: "Browse watches priced below their demo retail price.", filterJson: { deal: true, sort: "discount" }, sortOrder: 3, heroImageUrl: "/seed/deals.svg" },
  ]).onConflictDoNothing();
  const [automatic] = await tx.select().from(collections).where(eq(collections.slug, "automatic"));
  const freeDelivery = storeConfig.checkout.freeDeliveryOver;
  const deliveryCopy = freeDelivery === null
    ? storeConfig.checkout.deliveryZones.map((zone) => `${zone.label}: ${formatMoney(zone.fee)}`).join(" · ")
    : `Free delivery on orders of ${formatMoney(freeDelivery)} or more`;
  const bannerRows: typeof banners.$inferInsert[] = [
    { placement: "announcement", title: "Every watch in this catalog is fictional", href: "/products", sortOrder: 0 },
    { placement: "announcement", title: deliveryCopy, href: "/pages/delivery-returns", sortOrder: 1 },
    { placement: "hero", title: "Timepieces worth wearing", subtitle: "Quartz, automatic and smart watches from our invented houses.", imageUrl: "/editorial/watch-still-life.webp", href: "/products?sort=newest", ctaLabel: "Explore new arrivals", sortOrder: 0 },
    { placement: "hero", title: "Built for every wrist", subtitle: "Case sizes from 34 to 46 mm, with the movement and strap you prefer.", imageUrl: "/seed/hero-field.svg", href: "/products?size=36-40", ctaLabel: "Shop 36–40 mm", sortOrder: 1 },
    { placement: "event_card", title: "Automatic picks", subtitle: "Self-winding movements with sweeping seconds", imageUrl: "/seed/brand-avenmere-atelier-hero.svg", href: "/products?movement=automatic", ctaLabel: "Shop automatic", sortOrder: 0 },
    { placement: "event_card", title: "Dress watches", subtitle: "Slim cases and leather straps", imageUrl: "/seed/brand-elowen-stage-hero.svg", href: "/products?style=dress", ctaLabel: "Shop dress watches", sortOrder: 1 },
    { placement: "promo_strip", title: "A conversation before every delivery", subtitle: storeConfig.checkout.confirmationNote, href: "/pages/delivery-returns", ctaLabel: "How ordering works", sortOrder: 0 },
  ];
  await tx.insert(banners).values(bannerRows.map((banner) => ({ ...banner, startsAt: ago(now, 24) })));
  // Homepage order: trust first, then browse paths, then merchandising.
  await tx.insert(homepageSections).values([
    { type: "hero", config: {}, sortOrder: 0 },
    { type: "value_props", title: "Why shop with us", config: { items: [
      { icon: "phone", title: "Confirmed by phone", description: "We call to confirm every order before it ships." },
      { icon: "truck", title: "Clear delivery fees", description: deliveryCopy },
      { icon: "shield-check", title: "Know what you buy", description: "Movement, case size, condition and options on every page." },
      { icon: "message-circle", title: "Help choosing", description: `Call ${storeConfig.contact.phone} for advice.` },
    ] }, sortOrder: 1 },
    { type: "category_tiles", title: "Shop by category", config: { tiles: ["men", "women", "automatic", "deals"].map((slug, index) => ({ title: ["Men", "Women", "Automatic", "Deals"][index], href: `/c/${slug}`, imageUrl: `/seed/${slug}.svg` })) }, sortOrder: 2 },
    { type: "product_carousel", title: "Today's deals", config: { source: "deals", limit: 8 }, sortOrder: 3 },
    { type: "event_cards", title: "Movements & styles", config: {}, sortOrder: 4 },
    { type: "brand_strip", title: "Watch houses", config: {}, sortOrder: 5 },
    { type: "product_carousel", title: "Trending now", config: { source: "featured", limit: 8 }, sortOrder: 6 },
    { type: "collection_banner", title: "Mechanical, not battery", subtitle: "Discover our imagined automatic models.", config: { collectionId: automatic.id, imageUrl: "/seed/automatic.svg", href: "/c/automatic", ctaLabel: "Explore automatic" }, sortOrder: 7 },
    { type: "product_carousel", title: "New arrivals", config: { source: "new", limit: 8 }, sortOrder: 8 },
  ]);
  const zones = storeConfig.checkout.deliveryZones.map((zone) => `- ${zone.label}: ${formatMoney(zone.fee)}; estimated ${zone.etaDays}.`).join("\n");
  await tx.insert(staticPages).values([
    { slug: "about", title: "About us", body: `# About ${storeConfig.store.name}\n\n${storeConfig.store.tagline}\n\nThis is a demonstration watch store. Every house, model and price in this catalog is fictional, and all watch artwork is generated for the template.\n\nBrowse without creating an account. Our team confirms orders by phone.\n\nContact: ${storeConfig.contact.phone}${storeConfig.contact.email ? ` · ${storeConfig.contact.email}` : ""}.` },
    { slug: "delivery-returns", title: "Delivery & returns", body: `# Delivery & returns\n\n${storeConfig.checkout.confirmationNote}\n\n## Delivery zones\n\n${zones}\n\n${deliveryCopy}. Delivery estimates begin after confirmation.\n\n## Returns\n\nContact ${storeConfig.contact.phone} with your order number within the return window. Watches must come back unworn, with the box, papers and all links included. This demo content must be replaced with the retailer's own return policy before accepting real orders.` },
    { slug: "authenticity", title: "Authenticity", body: "# Know what you are buying\n\nOur product pages show the brand type, movement, case size, case material, strap, glass, water resistance, condition, warranty and grouped features. Box and papers are listed as features when they are included, and used or open-box stock is labelled explicitly.\n\n## Brand types\n\n- **Imported** — supplied through an import channel.\n- **Master copy** and **first copy** — copy-tier watches, labelled as such on every page.\n- **Local** — assembled or finished locally.\n\n## Warranty and box and papers\n\nEach listing states its warranty period in months. A watch sold with its box and papers says so in the features list; do not assume packaging on models that do not mention it.\n\nThis template uses fictional merchandise and original placeholder artwork. A retailer must replace this page with its own sourcing and authenticity information before launch." },
    { slug: "privacy", title: "Privacy", body: `# Privacy\n\nThis demo checkout collects a name, phone number, delivery address and optional email to fulfill an order. Customers do not create login accounts.\n\nOrder tracking requires both the order number and phone number. Store staff use order notes and call history to manage delivery.\n\nContact ${storeConfig.contact.email ?? storeConfig.contact.phone} about information supplied to the store. Replace this illustrative page with the retailer's applicable privacy policy before launch.` },
  ]).onConflictDoNothing();
}

const demoPaths: OrderStatus[][] = [
  [], [], [], [], ["confirmed"], ["confirmed"],
  ["confirmed", "packed"], ["confirmed", "packed"],
  ["confirmed", "packed", "shipped"], ["confirmed", "packed", "shipped"],
  ["confirmed", "packed", "shipped", "delivered"], ["confirmed", "packed", "shipped", "delivered"],
  ["cancelled"], ["confirmed", "cancelled"], ["confirmed", "packed", "shipped", "returned"],
];

async function seedOrders(tx: DbTransaction, now: Date, adminId: string) {
  const enabledPayments = (["cod", "bkash", "nagad"] as const).filter((method) => storeConfig.checkout.paymentMethods[method].enabled);
  if (!enabledPayments.length) throw new Error("Demo orders require at least one enabled checkout payment method.");
  const demoCustomers: typeof customers.$inferSelect[] = [];
  for (let index = 0; index < 10; index++) {
    const phone = normalizePhone(`01700000${String(100 + index)}`);
    const zone = storeConfig.checkout.deliveryZones[index % storeConfig.checkout.deliveryZones.length];
    await tx.insert(customers).values({
      phone, name: `Demo Customer ${index + 1}`, email: `customer${index + 1}@example.com`,
      defaultAddress: { line1: `Demo House ${index + 1}, Example Road`, area: "Demo Area", city: "Dhaka", zone_id: zone.id },
      tags: index < 5 ? ["demo", "returning"] : ["demo"], internalNote: "Fictional fixture. Do not call or deliver.",
      ...dates(ago(now, 30 * 24)),
    }).onConflictDoNothing();
    const [customer] = await tx.select().from(customers).where(eq(customers.phone, phone));
    demoCustomers.push(customer);
  }
  for (const [index, path] of demoPaths.entries()) {
    const status = path.at(-1) ?? "pending";
    const age = { pending: (index + 1) * 2, confirmed: 26, packed: 40, shipped: 64, delivered: 144, cancelled: 40, returned: 240 }[status];
    const createdAt = ago(now, age + (index % 2));
    const at = (hours: number) => new Date(createdAt.getTime() + hours * hour);
    const customer = demoCustomers[index % demoCustomers.length];
    const zone = storeConfig.checkout.deliveryZones[index % storeConfig.checkout.deliveryZones.length];
    const method = enabledPayments[index % enabledPayments.length];
    const itemRows: typeof orderItems.$inferInsert[] = [];
    const orderId = createId();
    for (const offset of [0, 1]) {
      // Snapshot current catalog data, never fixture prices supplied as an order payload.
      const [item] = await tx.select({ product: products, variant: productVariants, brand: brands }).from(products)
        .innerJoin(productVariants, and(eq(productVariants.productId, products.id), eq(productVariants.isDefault, true)))
        .innerJoin(brands, eq(brands.id, products.brandId)).where(eq(products.slug, demoProducts[index * 2 + offset].slug));
      if (!item) throw new Error("A demo order product needs a default variant.");
      const [image] = await tx.select().from(productImages).where(and(eq(productImages.productId, item.product.id), eq(productImages.sortOrder, 0)));
      const quantity = offset === 0 && index % 5 === 0 ? 2 : 1;
      itemRows.push({ orderId, productId: item.product.id, variantId: item.variant.id, productName: item.product.name, brandName: item.brand.name,
        variantLabel: item.variant.optionLabel ?? "Standard", imageUrl: image?.url,
        unitPrice: item.variant.price, quantity, lineTotal: item.variant.price * quantity,
        // Freeze the cost the demo sold at, just as confirmation does.
        costPrice: item.variant.costPrice, ...dates(createdAt) });
    }
    const subtotal = itemRows.reduce((sum, item) => sum + item.lineTotal, 0);
    const deliveryFee = storeConfig.checkout.freeDeliveryOver !== null && subtotal >= storeConfig.checkout.freeDeliveryOver ? 0 : zone.fee;
    await tx.insert(orders).values({
      id: orderId, orderNumber: await nextOrderNumber(tx), customerId: customer.id,
      customerName: customer.name, customerPhone: customer.phone, customerEmail: customer.email,
      shippingAddress: { ...customer.defaultAddress!, zone_id: zone.id }, deliveryZoneId: zone.id,
      deliveryFee, subtotal, total: subtotal + deliveryFee, paymentMethod: method,
      paymentTxnId: method === "cod" ? null : `DEMO-TRX-${String(index + 1).padStart(4, "0")}`,
      customerNote: index % 3 === 0 ? "Please call before delivery. This is a fictional demo order." : "Fictional demo order; do not fulfill.",
      ...dates(createdAt),
    });
    await tx.insert(orderItems).values(itemRows);
    await tx.insert(orderEvents).values([
      { orderId, type: "status_change", toStatus: "pending", actor: "system", message: "Order placed; awaiting phone confirmation.", ...dates(createdAt) },
      { orderId, type: "system", actor: "system", message: "Demo order received through the web checkout fixture. No notification was sent.", ...dates(at(0.01)) },
      { orderId, type: "note", actor: adminId, message: "Delivery address reviewed. Pack the watch box flat and protect the clasp.", ...dates(at(0.15)) },
      { orderId, type: "call_logged", actor: adminId, message: status === "pending" ? "No answer on first call; follow up later." : index === 12 ? "Customer declined during the confirmation call." : "Spoke with customer; items and delivery address confirmed.", ...dates(at(0.5)) },
    ]);
    for (const [step, to] of path.entries()) {
      await transitionOrderInTransaction(tx, orderId, to, {
        actor: adminId, occurredAt: at([1, 18, 30, 100][step]), accounting: false,
        cancelledReason: to === "cancelled" ? index === 12 ? "Customer declined" : "Customer requested cancellation before dispatch" : undefined,
        courierName: to === "shipped" ? "Demo Parcel Service" : undefined,
        trackingId: to === "shipped" ? `DEMO-TRACK-${index + 1}` : undefined,
        paymentVerified: to === "confirmed" && method !== "cod" ? true : undefined,
        message: to === "returned" ? "Parcel returned unopened; stock restored after inspection." : undefined,
      });
    }
  }
}

const demoExpenseCategories = [
  { name: "Rent", isOverhead: true },
  { name: "Courier", isOverhead: false },
  { name: "Packaging", isOverhead: true },
  { name: "Advertising", isOverhead: true },
  { name: "Utilities", isOverhead: true },
];

const dhakaDay = (now: Date) => now.toLocaleDateString("en-CA", { timeZone: ADMIN_TIME_ZONE });

function shiftDay(day: string, offset: number) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

/** The first day of a month N months before the given calendar day. */
function firstOfMonth(day: string, monthsBack: number) {
  const [year, month] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1 - monthsBack, 1)).toISOString().slice(0, 10);
}

/**
 * A small, obviously fictional set of books. Runs once, inside the demo seed's
 * transaction, and only when no real books exist: a store that already started
 * its own books must never have fixture money mixed into its ledger.
 */
async function seedBooks(tx: DbTransaction, now: Date): Promise<boolean> {
  if (!isAccountingEnabled() || (await seeded(tx, `${demoSeedKey}_accounting`))) return false;

  const [live] = await tx.select({ key: settings.key }).from(settings).where(eq(settings.key, GO_LIVE_SETTING_KEY));
  const [[ledgerCount], [holderCount]] = await Promise.all([
    tx.select({ count: sql<string>`count(*)::int` }).from(ledgerEntries),
    tx.select({ count: sql<string>`count(*)::int` }).from(capitalHolders),
  ]);
  if (live || Number(ledgerCount?.count ?? 0) > 0 || Number(holderCount?.count ?? 0) > 0) return false;

  let accounts = await tx.select().from(moneyAccounts);
  if (!accounts.length) {
    await tx.insert(moneyAccounts).values(defaultMoneyAccounts()).onConflictDoNothing();
    accounts = await tx.select().from(moneyAccounts);
  }
  const byKind = new Map<string, (typeof accounts)[number]>();
  for (const account of accounts) if (!byKind.has(account.kind)) byKind.set(account.kind, account);
  const anchor = byKind.get("cash") ?? byKind.get("bank") ?? accounts[0];
  if (!anchor) return false;

  const today = dhakaDay(now);
  const goLiveDate = firstOfMonth(today, 2);
  const onOrAfterGoLive = (day: string) => (day < goLiveDate ? goLiveDate : day);
  const opening = [
    ["cash", 45_000],
    ["bkash", 80_000],
    ["nagad", 15_000],
    ["bank", 127_000],
  ].flatMap(([kind, wholeUnits]) => {
    const account = byKind.get(String(kind));
    return account ? [{ account, amount: demoMoney(Number(wholeUnits)) }] : [];
  });
  const openingTotal = opening.reduce((sum, line) => sum + line.amount, 0);

  const owner = { id: createId(), name: "Demo Owner", ownershipBp: 6_000, profitShareBp: 7_000, note: "Fictional seed holder." };
  const partner = { id: createId(), name: "Demo Partner", ownershipBp: 4_000, profitShareBp: 3_000, note: "Fictional seed holder." };
  await tx.insert(capitalHolders).values([owner, partner]);
  await tx
    .insert(expenseCategories)
    .values(demoExpenseCategories.map((category, index) => ({ ...category, sortOrder: index })))
    .onConflictDoNothing();
  const categories = await tx.select().from(expenseCategories);
  const category = (name: string) => categories.find((row) => row.name === name) ?? categories[0];
  await tx.insert(settings).values({ key: GO_LIVE_SETTING_KEY, value: goLiveDate });
  await ensureInitialShares(tx, goLiveDate);

  const actor = "system";
  for (const line of opening) {
    await postEntryInTransaction(tx, {
      occurredAt: goLiveDate,
      kind: "opening_balance",
      direction: "in",
      amount: line.amount,
      moneyAccountId: line.account.id,
      note: "Fictional opening balance",
      actor,
    });
  }
  const ownerCapital = Math.round((openingTotal * owner.ownershipBp) / 10_000);
  const partnerCapital = openingTotal - ownerCapital;
  await postEntryInTransaction(tx, {
    occurredAt: goLiveDate,
    kind: "opening_capital",
    direction: "in",
    amount: ownerCapital,
    moneyAccountId: anchor.id,
    holderId: owner.id,
    groupId: OPENING_CAPITAL_GROUP,
    note: "Fictional opening capital",
    actor,
  });
  await postEntryInTransaction(tx, {
    occurredAt: goLiveDate,
    kind: "opening_capital",
    direction: "in",
    amount: partnerCapital,
    moneyAccountId: anchor.id,
    holderId: partner.id,
    groupId: OPENING_CAPITAL_GROUP,
    note: "Fictional opening capital",
    actor,
  });

  await postEntryInTransaction(tx, {
    occurredAt: onOrAfterGoLive(shiftDay(today, -35)),
    kind: "capital_contribution",
    direction: "in",
    amount: demoMoney(20_000),
    moneyAccountId: anchor.id,
    holderId: owner.id,
    note: "Fictional contribution by the owner",
    actor,
  });
  await postEntryInTransaction(tx, {
    occurredAt: onOrAfterGoLive(shiftDay(today, -20)),
    kind: "drawing",
    direction: "out",
    amount: demoMoney(5_000),
    moneyAccountId: anchor.id,
    holderId: owner.id,
    note: "Fictional owner drawing",
    actor,
  });

  const expenses = [
    { name: "Rent", kind: "cash", wholeUnits: 15_000, daysAgo: 28 },
    { name: "Packaging", kind: "cash", wholeUnits: 2_500, daysAgo: 16 },
    { name: "Advertising", kind: "bkash", wholeUnits: 6_000, daysAgo: 9 },
    { name: "Courier", kind: "cash", wholeUnits: 3_200, daysAgo: 3 },
  ];
  for (const expense of expenses) {
    const expenseCategory = category(expense.name);
    if (!expenseCategory) continue;
    await postEntryInTransaction(tx, {
      occurredAt: onOrAfterGoLive(shiftDay(today, -expense.daysAgo)),
      kind: "expense",
      direction: "out",
      amount: demoMoney(expense.wholeUnits),
      moneyAccountId: (byKind.get(expense.kind) ?? anchor).id,
      expenseCategoryId: expenseCategory.id,
      note: `Fictional ${expense.name.toLowerCase()} expense`,
      actor,
    });
  }

  const distributionTotal = demoMoney(10_000);
  const parts = splitByProfitShare(distributionTotal, [
    { id: owner.id, name: owner.name, profitShareBp: owner.profitShareBp },
    { id: partner.id, name: partner.name, profitShareBp: partner.profitShareBp },
  ]);
  const groupId = createId();
  const occurredAt = onOrAfterGoLive(shiftDay(today, -2));
  for (const part of parts) {
    await postEntryInTransaction(tx, {
      occurredAt,
      kind: "profit_distribution",
      direction: "out",
      amount: part.amount,
      moneyAccountId: anchor.id,
      holderId: part.holderId,
      groupId,
      note: "Fictional profit distribution, split by profit share",
      actor,
    });
  }

  // The demo catalog seeds delivered orders before the books exist, so post
  // their sales and costs now, at the event dates, rather than leaving a demo
  // whose dashboard and books disagree.
  await reconcileOrderBooksInTransaction(tx, actor);

  await markSeeded(tx, `${demoSeedKey}_accounting`, now);
  return true;
}

async function seedOptionalFeatures(tx: DbTransaction, now: Date) {
  if (storeConfig.features.coupons && !(await seeded(tx, `${demoSeedKey}_coupons`))) {
    await tx.insert(coupons).values([
      { code: "DEMO10", type: "percent", value: 10, minSubtotal: demoMoney(2000), maxUses: 100, startsAt: ago(now, 24) },
      { code: "DEMO300", type: "fixed", value: demoMoney(300), minSubtotal: demoMoney(3000), maxUses: 50, startsAt: ago(now, 24) },
    ]).onConflictDoNothing();
    await markSeeded(tx, `${demoSeedKey}_coupons`, now);
  }
  if (storeConfig.features.reviews && !(await seeded(tx, `${demoSeedKey}_reviews`))) {
    const [delivered] = await tx.select({ productId: products.id, customerName: orders.customerName, customerPhone: orders.customerPhone })
      .from(orders).innerJoin(orderItems, eq(orderItems.orderId, orders.id))
      .innerJoin(productVariants, eq(productVariants.id, orderItems.variantId))
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(eq(orders.status, "delivered")).limit(1);
    if (delivered) {
      await tx.insert(reviews).values([
        { ...delivered, rating: 5, title: "A thoughtful everyday watch", body: "Fictional demo review: the case wears comfortably and the bracelet was easy to size. The package arrived safely.", status: "approved", verifiedPurchase: true },
        { productId: delivered.productId, customerName: "Demo Reviewer", rating: 4, title: "Soft and easy to wear", body: "Fictional demo review awaiting moderation.", status: "pending", verifiedPurchase: false },
        { productId: delivered.productId, customerName: "Demo Review Example", rating: 2, body: "Fictional off-topic review illustrating the rejected moderation state.", status: "rejected", verifiedPurchase: false },
      ]);
    }
    await markSeeded(tx, `${demoSeedKey}_reviews`, now);
  }
  // Phase 5 demo depth: rating spreads, verified badges and a non-live coupon.
  // Separate markers so stores seeded before these fixtures existed get them once.
  if (storeConfig.features.coupons && !(await seeded(tx, `${demoSeedKey}_coupons_v2`))) {
    await tx.insert(coupons).values([
      { code: "DEMOEXPIRED", type: "percent", value: 15, maxUses: 20, usedCount: 7, startsAt: ago(now, 60 * 24), endsAt: ago(now, 30 * 24) },
    ]).onConflictDoNothing();
    await markSeeded(tx, `${demoSeedKey}_coupons_v2`, now);
  }
  if (storeConfig.features.reviews && !(await seeded(tx, `${demoSeedKey}_reviews_v2`))) {
    const delivered = await tx.selectDistinctOn([products.id], { productId: products.id, customerName: orders.customerName, customerPhone: orders.customerPhone, slug: products.slug })
      .from(orders).innerJoin(orderItems, eq(orderItems.orderId, orders.id))
      .innerJoin(productVariants, eq(productVariants.id, orderItems.variantId))
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(eq(orders.status, "delivered")).orderBy(products.id);
    const [first, ...others] = delivered.sort((a, b) => a.slug.localeCompare(b.slug));
    const body = (text: string) => `Fictional demo review: ${text}`;
    const rows: typeof reviews.$inferInsert[] = [];
    // The product already carrying the v1 approved review gets a full spread.
    const [v1] = await tx.select({ productId: reviews.productId }).from(reviews).where(eq(reviews.status, "approved")).limit(1);
    const spreadProduct = v1?.productId ?? first?.productId;
    if (spreadProduct) {
      rows.push(
        { productId: spreadProduct, customerName: "Demo Shopper Nadia", rating: 5, title: "My daily watch now", body: body("keeps good time and still looks sharp after a month of daily wear."), status: "approved", ...dates(ago(now, 20 * 24)) },
        { productId: spreadProduct, customerName: "Demo Shopper Arif", rating: 4, title: "Great, a little heavy", body: body("the case is lovely, though it wears heavier than I expected on a small wrist."), status: "approved", ...dates(ago(now, 14 * 24)) },
        { productId: spreadProduct, customerName: "Demo Shopper Tania", rating: 4, body: body("the bracelet rattles a little, but the timekeeping has been spot on."), status: "approved", ...dates(ago(now, 9 * 24)) },
        { productId: spreadProduct, customerName: "Demo Shopper Rafi", rating: 3, title: "Nice but not for sport", body: body("handsome, but I would not take it swimming. Better for the office."), status: "approved", ...dates(ago(now, 4 * 24)) },
      );
    }
    // Verified purchases: the delivered customers review what they bought.
    for (const [i, row] of [first, ...others].filter(Boolean).entries()) {
      if (row.productId === spreadProduct) continue;
      rows.push({ productId: row.productId, customerName: row.customerName, customerPhone: row.customerPhone, rating: i % 2 ? 4 : 5, title: i % 2 ? "Well packed, as described" : "Exactly as expected", body: body("delivery was quick and the watch arrived in its box, running."), status: "approved", verifiedPurchase: true, ...dates(ago(now, 3 * 24 + i)) });
    }
    rows.push({ productId: spreadProduct ?? first.productId, customerName: "Demo Visitor", rating: 1, title: "Strap was wrong size", body: body("waiting for moderation. Illustrates a low rating in the queue."), status: "pending", ...dates(ago(now, 5)) });
    if (rows.length) await tx.insert(reviews).values(rows);
    await markSeeded(tx, `${demoSeedKey}_reviews_v2`, now);
  }
}

async function main() {
  // Any real Postgres may be reachable from the internet; never create a guessable admin there.
  if ((env.DATABASE_URL || env.NODE_ENV === "production") && (env.ADMIN_EMAIL === "admin@example.com" || env.ADMIN_PASSWORD === "admin1234")) {
    console.error("Refusing to seed: ADMIN_EMAIL and ADMIN_PASSWORD are still the demo defaults. Set both (see .env.example) and run `pnpm db:seed` again.");
    process.exitCode = 1;
    return;
  }
  // `pnpm db:seed --admin-only` (or SEED_DEMO_DATA=false): a real store's first
  // run, without the demo catalog, customers or orders.
  if (process.argv.includes("--admin-only") || process.env.SEED_DEMO_DATA === "false") {
    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(727017, 1)`);
      await seedAdmin(tx);
    });
    console.log(`Admin account ${env.ADMIN_EMAIL.toLowerCase()} is ready. No demo data was added.`);
    return;
  }
  const result = await db.transaction(async (tx) => {
    // Serialize seed runs across Postgres clients. The marker and fixtures commit together.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(727017, 1)`);
    const adminId = await seedAdmin(tx);
    const alreadySeeded = await seeded(tx, demoSeedKey);
    const now = new Date();
    if (!alreadySeeded) {
      await seedCatalog(tx, now);
      await seedMerchandising(tx, now);
      await seedOrders(tx, now, adminId);
      await markSeeded(tx, demoSeedKey, now);
    }
    await seedOptionalFeatures(tx, now);
    // Outside the demo-catalog marker so stores seeded before the books existed
    // still get them once. It writes nothing when the store has real books.
    const booksSeeded = await seedBooks(tx, now);
    return { alreadySeeded, booksSeeded };
  });
  console.log(result.alreadySeeded ? "Demo seed already applied; catalog edits, stock, orders, timelines, and admin credentials preserved." : "Seeded 10 fictional watch houses, 48 features, 40 models, 80 options, 80 images, 4 collections, 7 banners, 9 homepage sections, 4 pages, 10 customers, and 15 orders.");
  console.log(`Optional fixtures: coupons ${storeConfig.features.coupons ? "enabled (3)" : "disabled"}; reviews ${storeConfig.features.reviews ? "enabled" : "disabled"}. Admin account checked without resetting existing credentials.`);
  console.log(
    result.booksSeeded
      ? "Seeded fictional books: wallets, expense categories, two holders, go-live opening balances, delivered sales, expenses and one distribution."
      : isAccountingEnabled()
        ? "Accounting left untouched: books already seeded or a real ledger exists."
        : "Accounting skipped: the feature is off or demo mode is on.",
  );
}

main().catch((error) => { console.error("Seed failed:", error); process.exitCode = 1; }).finally(closeDb);
