import { relations, sql } from "drizzle-orm";
import { boolean, check, customType, date, index, integer, jsonb, pgEnum, pgSequence, pgTable, primaryKey, text, timestamp, uniqueIndex, type AnyPgColumn } from "drizzle-orm/pg-core";
import { createId } from "../lib/id";

const id = () => text("id").primaryKey().$defaultFn(createId);
const timestamps = () => ({
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const brandType = pgEnum("brand_type", ["imported", "mastercopy", "firstcopy", "local"]);
export const gender = pgEnum("gender", ["men", "women", "unisex"]);
export const featureGroup = pgEnum("feature_group", ["display", "complications", "durability", "movement", "case", "strap"]);
export const condition = pgEnum("product_condition", ["new", "open_box", "refurbished", "used"]);
export const orderStatus = pgEnum("order_status", ["pending", "confirmed", "packed", "shipped", "delivered", "cancelled", "returned"]);
export type OrderStatus = (typeof orderStatus.enumValues)[number];
export const paymentMethod = pgEnum("payment_method", ["cod", "bkash", "nagad"]);
export const orderSource = pgEnum("order_source", ["web"]);
export const orderEventType = pgEnum("order_event_type", ["status_change", "note", "call_logged", "system"]);
export const bannerPlacement = pgEnum("banner_placement", ["announcement", "hero", "event_card", "promo_strip"]);
export const homepageSectionType = pgEnum("homepage_section_type", ["hero", "category_tiles", "event_cards", "product_carousel", "brand_strip", "value_props", "collection_banner"]);
export const couponType = pgEnum("coupon_type", ["percent", "fixed"]);
export const reviewStatus = pgEnum("review_status", ["pending", "approved", "rejected"]);
export const orderNumberSequence = pgSequence("order_number_seq", { startWith: 1001, increment: 1 });
export const movement = pgEnum("movement", ["quartz", "automatic", "mechanical", "solar", "digital", "smart"]);
export const caseMaterial = pgEnum("case_material", ["stainless_steel", "alloy", "titanium", "ceramic", "gold_plated", "plastic"]);
export const strapType = pgEnum("strap_type", ["leather", "steel", "mesh", "rubber", "silicone", "fabric"]);
export const moneyAccountKind = pgEnum("money_account_kind", ["cash", "bkash", "nagad", "bank"]);
export const ledgerEntryKind = pgEnum("ledger_entry_kind", [
  "opening_balance", "opening_capital", "opening_stock",
  "sale_collection", "sale_return", "cogs", "cogs_return", "inventory_purchase",
  "expense", "capital_contribution", "drawing", "profit_distribution", "adjustment",
]);
export const ledgerDirection = pgEnum("ledger_direction", ["in", "out"]);
export type MoneyAccountKind = (typeof moneyAccountKind.enumValues)[number];
export type LedgerEntryKind = (typeof ledgerEntryKind.enumValues)[number];
export type LedgerDirection = (typeof ledgerDirection.enumValues)[number];

/** Saved URL filter values. Phase 2 validates these in the shared catalog query layer. */
export type CatalogFilters = {
  brand?: string[]; brandType?: (typeof brandType.enumValues)[number][];
  gender?: (typeof gender.enumValues)[number][];
  condition?: (typeof condition.enumValues)[number][];
  movement?: (typeof movement.enumValues)[number][];
  style?: string[];
  material?: (typeof caseMaterial.enumValues)[number][];
  strap?: (typeof strapType.enumValues)[number][];
  dial?: string[]; glass?: string[];
  feature?: string[];
  size?: ("under-36" | "36-40" | "41-44" | "45-plus")[];
  water?: number;
  minPrice?: number; maxPrice?: number;
  inStock?: boolean; deal?: boolean; q?: string;
  sort?: "newest" | "price-asc" | "price-desc" | "discount" | "name";
};
export type ShippingAddress = { line1: string; line2?: string; area: string; city: string; zone_id: string };
export type HomepageSectionConfig = {
  source?: "featured" | "new" | "deals" | "collection"; collectionId?: string; limit?: number;
  tiles?: { title: string; href: string; imageUrl: string }[];
  items?: { icon: string; title: string; description: string }[];
  imageUrl?: string; href?: string; ctaLabel?: string;
};

export const brands = pgTable("brands", {
  id: id(), name: text("name").notNull(), slug: text("slug").notNull().unique(),
  brandType: brandType("brand_type").notNull(), logoUrl: text("logo_url"), heroImageUrl: text("hero_image_url"),
  description: text("description"), isFeatured: boolean("is_featured").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0), ...timestamps(),
}, (t) => [index("brands_type_idx").on(t.brandType)]);

export const collections = pgTable("collections", {
  id: id(), name: text("name").notNull(), slug: text("slug").notNull().unique(), description: text("description"),
  heroImageUrl: text("hero_image_url"), filterJson: jsonb("filter_json").$type<CatalogFilters>().notNull().default({}),
  sortOrder: integer("sort_order").notNull().default(0), isActive: boolean("is_active").notNull().default(true), ...timestamps(),
});
export const features = pgTable("features", {
  id: id(), name: text("name").notNull().unique(), slug: text("slug").notNull().unique(), group: featureGroup("group").notNull(), ...timestamps(),
}, (t) => [index("features_group_idx").on(t.group)]);
export const products = pgTable("products", {
  id: id(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  brandId: text("brand_id").notNull().references(() => brands.id, { onDelete: "restrict" }),
  collectionName: text("collection_name"),
  description: text("description").notNull().default(""),
  gender: gender("gender").notNull(),
  condition: condition("condition").notNull().default("new"),
  movement: movement("movement").notNull(),
  style: text("style"),                       // dress | sport | casual | digital
  caseSizeMm: integer("case_size_mm"),
  caseMaterial: caseMaterial("case_material"),
  strapType: strapType("strap_type"),
  glass: text("glass"),                       // mineral | sapphire | acrylic
  waterResistanceM: integer("water_resistance_m"),
  dialColor: text("dial_color"),
  referenceNo: text("reference_no"),
  warrantyMonths: integer("warranty_months"),
  launchYear: integer("launch_year"),
  countryOfOrigin: text("country_of_origin"),
  groundShippingOnly: boolean("ground_shipping_only").notNull().default(false),
  isFeatured: boolean("is_featured").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}), ...timestamps(),
}, (t) => [
  index("products_brand_idx").on(t.brandId),
  index("products_gender_idx").on(t.gender),
  index("products_condition_idx").on(t.condition),
  index("products_movement_idx").on(t.movement),
  index("products_style_idx").on(t.style),
  index("products_case_size_idx").on(t.caseSizeMm),
  index("products_active_created_idx").on(t.isActive, t.createdAt),
  index("products_featured_idx").on(t.isFeatured),
  check("products_caseSize_Mm_check", sql`${t.caseSizeMm} IS NULL OR ${t.caseSizeMm} > 0`),
  check("products_water_check", sql`${t.waterResistanceM} IS NULL OR ${t.waterResistanceM} >= 0`),
  check("products_warrantyMonths_check", sql`${t.warrantyMonths} IS NULL OR ${t.warrantyMonths} >= 0`),
]);
export const productFeatures = pgTable("product_features", {
  productId: text("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  featureId: text("feature_id").notNull().references(() => features.id, { onDelete: "restrict" }),
  ...timestamps(),
}, (t) => [primaryKey({ columns: [t.productId, t.featureId] }), index("product_features_feature_idx").on(t.featureId, t.productId)]);
export const productVariants = pgTable("product_variants", {
  id: id(), productId: text("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  sku: text("sku").notNull().unique(),
  optionLabel: text("option_label"),
  retailPrice: integer("retail_price").notNull(), price: integer("price").notNull(), costPrice: integer("cost_price").notNull(),
  stockQuantity: integer("stock_quantity").notNull().default(0), lowStockOverride: integer("low_stock_override"), barcode: text("barcode"),
  isDefault: boolean("is_default").notNull().default(false), isActive: boolean("is_active").notNull().default(true), ...timestamps(),
}, (t) => [
  index("variants_product_idx").on(t.productId),
  index("variants_price_idx").on(t.price),
  index("variants_stock_idx").on(t.stockQuantity),
  uniqueIndex("variants_one_default_idx").on(t.productId).where(sql`${t.isDefault} = true`),
  check("variants_price_check", sql`${t.price} >= 0 AND ${t.price} <= ${t.retailPrice}`),
  check("variants_cost_check", sql`${t.costPrice} >= 0`),
  check("variants_stock_check", sql`${t.stockQuantity} >= 0`),
  check("variants_low_stock_check", sql`${t.lowStockOverride} IS NULL OR ${t.lowStockOverride} >= 0`),
]);
export const productImages = pgTable("product_images", {
  id: id(), productId: text("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  url: text("url").notNull(), alt: text("alt").notNull(), sortOrder: integer("sort_order").notNull().default(0), ...timestamps(),
}, (t) => [index("product_images_order_idx").on(t.productId, t.sortOrder)]);
export const customers = pgTable("customers", {
  id: id(), phone: text("phone").notNull().unique(), name: text("name").notNull(), email: text("email"),
  defaultAddress: jsonb("default_address").$type<ShippingAddress>(), tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
  internalNote: text("internal_note"), isBlocked: boolean("is_blocked").notNull().default(false), ...timestamps(),
}, (t) => [check("customers_phone_e164_check", sql`${t.phone} ~ '^[+][1-9][0-9]{7,14}$'`)]);
export const orders = pgTable("orders", {
  id: id(), orderNumber: text("order_number").notNull().unique(),
  customerId: text("customer_id").notNull().references(() => customers.id, { onDelete: "restrict" }),
  status: orderStatus("status").notNull().default("pending"),
  customerName: text("customer_name").notNull(), customerPhone: text("customer_phone").notNull(), customerEmail: text("customer_email"),
  shippingAddress: jsonb("shipping_address").$type<ShippingAddress>().notNull(), deliveryZoneId: text("delivery_zone_id").notNull(),
  deliveryFee: integer("delivery_fee").notNull(), subtotal: integer("subtotal").notNull(), discount: integer("discount").notNull().default(0), total: integer("total").notNull(),
  /** What the shop actually paid the courier. Attribution only; the bill lives in the ledger. */
  courierCost: integer("courier_cost").notNull().default(0),
  paymentMethod: paymentMethod("payment_method").notNull(), paymentTxnId: text("payment_txn_id"), paymentVerified: boolean("payment_verified").notNull().default(false),
  couponCode: text("coupon_code"), customerNote: text("customer_note"), courierName: text("courier_name"), trackingId: text("tracking_id"),
  cancelledReason: text("cancelled_reason"), source: orderSource("source").notNull().default("web"), ...timestamps(),
}, (t) => [
  index("orders_customer_idx").on(t.customerId), index("orders_status_created_idx").on(t.status, t.createdAt),
  index("orders_created_idx").on(t.createdAt), index("orders_phone_idx").on(t.customerPhone), index("orders_payment_idx").on(t.paymentMethod),
  check("orders_amounts_check", sql`${t.subtotal} >= 0 AND ${t.deliveryFee} >= 0 AND ${t.discount} >= 0 AND ${t.discount} <= ${t.subtotal} + ${t.deliveryFee} AND ${t.total} = ${t.subtotal} + ${t.deliveryFee} - ${t.discount}`),
  check("orders_courier_cost_check", sql`${t.courierCost} >= 0`),
]);
export const orderItems = pgTable("order_items", {
  id: id(), orderId: text("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  /** Snapshot link kept after an option is removed so sales history still guards product deletion. */
  productId: text("product_id").references(() => products.id, { onDelete: "set null" }),
  variantId: text("variant_id").references(() => productVariants.id, { onDelete: "set null" }),
  productName: text("product_name").notNull(), variantLabel: text("variant_label").notNull(), brandName: text("brand_name").notNull(), imageUrl: text("image_url"),
  unitPrice: integer("unit_price").notNull(), quantity: integer("quantity").notNull(), lineTotal: integer("line_total").notNull(),
  /** Unit cost snapshotted from the variant; refreshed when the order is confirmed. */
  costPrice: integer("cost_price").notNull(), ...timestamps(),
}, (t) => [index("order_items_order_idx").on(t.orderId), index("order_items_product_idx").on(t.productId), index("order_items_variant_idx").on(t.variantId),
  check("order_items_amounts_check", sql`${t.unitPrice} >= 0 AND ${t.quantity} > 0 AND ${t.lineTotal} = ${t.unitPrice}::bigint * ${t.quantity}`),
  check("order_items_cost_price_check", sql`${t.costPrice} >= 0`)]);
/**
 * One return event: a dated header plus the lines and quantities that came
 * back. A return can be partial and can happen more than once per order.
 */
export const orderReturns = pgTable("order_returns", {
  id: id(), orderId: text("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  occurredAt: date("occurred_at").notNull(),
  reason: text("reason"), actor: text("actor").notNull(), ...timestamps(),
}, (t) => [index("order_returns_order_idx").on(t.orderId, t.occurredAt)]);
export const orderReturnItems = pgTable("order_return_items", {
  id: id(), returnId: text("return_id").notNull().references(() => orderReturns.id, { onDelete: "cascade" }),
  orderItemId: text("order_item_id").notNull().references(() => orderItems.id, { onDelete: "cascade" }),
  /** Units that came back. Never more than the quantity ordered across all returns. */
  quantity: integer("quantity").notNull(),
  /** Units fit for the shelf. The rest are damaged and stay a cost. */
  restockedQuantity: integer("restocked_quantity").notNull(),
  ...timestamps(),
}, (t) => [
  index("order_return_items_return_idx").on(t.returnId),
  index("order_return_items_line_idx").on(t.orderItemId),
  uniqueIndex("order_return_items_once_idx").on(t.returnId, t.orderItemId),
  check("order_return_items_quantity_check", sql`${t.quantity} > 0`),
  check("order_return_items_restocked_check", sql`${t.restockedQuantity} >= 0 AND ${t.restockedQuantity} <= ${t.quantity}`),
]);
export const orderEvents = pgTable("order_events", {
  id: id(), orderId: text("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }), type: orderEventType("type").notNull(),
  fromStatus: orderStatus("from_status"), toStatus: orderStatus("to_status"), message: text("message"),
  // Deliberately not an FK: 'system' and historical/deleted admin IDs remain valid.
  actor: text("actor").notNull().default("system"), ...timestamps(),
}, (t) => [index("order_events_timeline_idx").on(t.orderId, t.createdAt), index("order_events_created_idx").on(t.createdAt)]);
export const banners = pgTable("banners", {
  id: id(), placement: bannerPlacement("placement").notNull(), title: text("title"), subtitle: text("subtitle"), imageUrl: text("image_url"), href: text("href"), ctaLabel: text("cta_label"),
  sortOrder: integer("sort_order").notNull().default(0), isActive: boolean("is_active").notNull().default(true),
  startsAt: timestamp("starts_at", { withTimezone: true }), endsAt: timestamp("ends_at", { withTimezone: true }), ...timestamps(),
}, (t) => [index("banners_placement_idx").on(t.placement, t.isActive, t.sortOrder), check("banners_window_check", sql`${t.endsAt} IS NULL OR ${t.startsAt} IS NULL OR ${t.endsAt} > ${t.startsAt}`)]);
export const homepageSections = pgTable("homepage_sections", {
  id: id(), type: homepageSectionType("type").notNull(), title: text("title"), subtitle: text("subtitle"),
  config: jsonb("config").$type<HomepageSectionConfig>().notNull().default({}), sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true), ...timestamps(),
}, (t) => [index("homepage_sections_order_idx").on(t.isActive, t.sortOrder)]);
export const staticPages = pgTable("static_pages", {
  id: id(), slug: text("slug").notNull().unique(), title: text("title").notNull(), body: text("body").notNull(), isActive: boolean("is_active").notNull().default(true), ...timestamps(),
});
/** Fixed-window request counters shared across serverless instances. Keys are SHA-256 hashes, never raw IPs or phones. */
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(), count: integer("count").notNull(), expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, (t) => [index("rate_limits_expires_idx").on(t.expiresAt)]);
export const settings = pgTable("settings", { key: text("key").primaryKey(), value: jsonb("value").$type<unknown>().notNull(), ...timestamps() });
export const coupons = pgTable("coupons", {
  id: id(), code: text("code").notNull().unique(), type: couponType("type").notNull(), value: integer("value").notNull(),
  minSubtotal: integer("min_subtotal"), maxUses: integer("max_uses"), usedCount: integer("used_count").notNull().default(0),
  startsAt: timestamp("starts_at", { withTimezone: true }), endsAt: timestamp("ends_at", { withTimezone: true }),
  isActive: boolean("is_active").notNull().default(true), ...timestamps(),
}, (t) => [check("coupons_code_check", sql`${t.code} = upper(${t.code}) AND length(${t.code}) > 0`),
  check("coupons_value_check", sql`${t.value} > 0 AND (${t.type} <> 'percent' OR ${t.value} <= 100)`),
  check("coupons_usage_check", sql`${t.usedCount} >= 0 AND (${t.maxUses} IS NULL OR ${t.maxUses} > 0) AND (${t.minSubtotal} IS NULL OR ${t.minSubtotal} >= 0)`),
  check("coupons_window_check", sql`${t.endsAt} IS NULL OR ${t.startsAt} IS NULL OR ${t.endsAt} > ${t.startsAt}`)]);
export const reviews = pgTable("reviews", {
  id: id(), productId: text("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  customerName: text("customer_name").notNull(), customerPhone: text("customer_phone"), rating: integer("rating").notNull(), title: text("title"), body: text("body").notNull(),
  status: reviewStatus("status").notNull().default("pending"), verifiedPurchase: boolean("verified_purchase").notNull().default(false), ...timestamps(),
}, (t) => [check("reviews_rating_check", sql`${t.rating} BETWEEN 1 AND 5`), index("reviews_product_status_idx").on(t.productId, t.status)]);

/**
 * Accounting (§ accounting spec). Every financial number is a sum over
 * `ledger_entries`; nothing is cached, so nothing can drift. Entries are
 * immutable — mistakes are voided and reversed, never edited or deleted.
 */
export const moneyAccounts = pgTable("money_accounts", {
  id: id(), name: text("name").notNull(), kind: moneyAccountKind("kind").notNull(),
  isActive: boolean("is_active").notNull().default(true), ...timestamps(),
});
export const capitalHolders = pgTable("capital_holders", {
  id: id(), name: text("name").notNull(), ownershipBp: integer("ownership_bp").notNull(),
  profitShareBp: integer("profit_share_bp").notNull(), isActive: boolean("is_active").notNull().default(true),
  note: text("note"), ...timestamps(),
}, (t) => [
  check("capital_holders_ownership_bp_check", sql`${t.ownershipBp} BETWEEN 0 AND 10000`),
  check("capital_holders_profit_share_bp_check", sql`${t.profitShareBp} BETWEEN 0 AND 10000`),
]);
/**
 * The profit share that applied from a date. The holder row keeps today's
 * share; this history keeps an old statement stable after a later change.
 */
export const holderProfitShares = pgTable("holder_profit_shares", {
  id: id(),
  holderId: text("holder_id").notNull().references(() => capitalHolders.id, { onDelete: "cascade" }),
  profitShareBp: integer("profit_share_bp").notNull(),
  effectiveFrom: date("effective_from").notNull(),
  ...timestamps(),
}, (t) => [
  uniqueIndex("holder_profit_shares_holder_date_idx").on(t.holderId, t.effectiveFrom),
  check("holder_profit_shares_profit_share_bp_check", sql`${t.profitShareBp} BETWEEN 0 AND 10000`),
]);
export const expenseCategories = pgTable("expense_categories", {
  id: id(), name: text("name").notNull().unique(), sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  /** Running costs are allocated across sold units; delivery bills are not. */
  isOverhead: boolean("is_overhead").notNull().default(true), ...timestamps(),
});
export const ledgerEntries = pgTable("ledger_entries", {
  id: id(), occurredAt: date("occurred_at").notNull(), kind: ledgerEntryKind("kind").notNull(),
  direction: ledgerDirection("direction").notNull(), amount: integer("amount").notNull(),
  /** Constrained to agree with `kind`: COGS and opening capital move no money. */
  affectsCash: boolean("affects_cash").notNull(),
  moneyAccountId: text("money_account_id").notNull().references(() => moneyAccounts.id, { onDelete: "restrict" }),
  holderId: text("holder_id").references(() => capitalHolders.id, { onDelete: "restrict" }),
  orderId: text("order_id").references(() => orders.id, { onDelete: "restrict" }),
  expenseCategoryId: text("expense_category_id").references(() => expenseCategories.id, { onDelete: "restrict" }),
  /** Shared by the rows of one multi-holder event such as a distribution. */
  groupId: text("group_id"),
  /** A reversal points back at the entry it cancels; both rows stay visible. */
  reversesId: text("reverses_id").references((): AnyPgColumn => ledgerEntries.id, { onDelete: "restrict" }),
  voidedAt: timestamp("voided_at", { withTimezone: true }), note: text("note"),
  // Deliberately not an FK (matches order_events): automatic posting uses "system".
  actor: text("actor").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("ledger_entries_occurred_idx").on(t.occurredAt),
  index("ledger_entries_account_occurred_idx").on(t.moneyAccountId, t.occurredAt),
  index("ledger_entries_holder_occurred_idx").on(t.holderId, t.occurredAt),
  index("ledger_entries_order_idx").on(t.orderId),
  index("ledger_entries_kind_idx").on(t.kind),
  check("ledger_entries_amount_check", sql`${t.amount} > 0`),
  check("ledger_entries_affects_cash_check", sql`${t.affectsCash} = (${t.kind} NOT IN ('cogs', 'cogs_return', 'opening_capital', 'opening_stock'))`),
  // An original entry's direction is fixed by its kind. A reversal (reverses_id set) is the
  // same kind in the opposite direction, so it is exempt from that rule.
  check("ledger_entries_direction_check", sql`${t.reversesId} IS NOT NULL OR (${t.kind} IN ('opening_balance', 'adjustment'))
    OR (${t.direction} = 'in' AND ${t.kind} IN ('opening_capital', 'opening_stock', 'sale_collection', 'cogs_return', 'capital_contribution'))
    OR (${t.direction} = 'out' AND ${t.kind} IN ('sale_return', 'cogs', 'inventory_purchase', 'expense', 'drawing', 'profit_distribution'))`),
]);

// Better Auth core tables use its singular model names and camelCase TS fields.
export const user = pgTable("user", {
  id: id(), name: text("name").notNull(), email: text("email").notNull().unique(), emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"), role: text("role").notNull().default("admin"), ...timestamps(),
});
export const session = pgTable("session", {
  id: id(), userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }), token: text("token").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(), ipAddress: text("ip_address"), userAgent: text("user_agent"), ...timestamps(),
}, (t) => [index("session_user_idx").on(t.userId)]);
export const account = pgTable("account", {
  id: id(), userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }), accountId: text("account_id").notNull(), providerId: text("provider_id").notNull(),
  accessToken: text("access_token"), refreshToken: text("refresh_token"), idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }), refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
  scope: text("scope"), password: text("password"), ...timestamps(),
}, (t) => [index("account_user_idx").on(t.userId), uniqueIndex("account_provider_account_idx").on(t.providerId, t.accountId)]);
export const verification = pgTable("verification", {
  id: id(), identifier: text("identifier").notNull(), value: text("value").notNull(), expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(), ...timestamps(),
}, (t) => [index("verification_identifier_idx").on(t.identifier)]);

/**
 * Phase 7 public demo (DEMO_MODE only): one row per visitor sandbox, a private
 * copy of the store tables in schema `demo_<id>`. Always empty on a real store.
 */
export const demoSandboxes = pgTable("demo_sandboxes", {
  id: text("id").primaryKey(), userId: text("user_id").notNull().unique().references(() => user.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(), createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("demo_sandboxes_expires_idx").on(t.expiresAt), check("demo_sandboxes_id_check", sql`${t.id} ~ '^[a-z0-9]{16}$'`)]);

const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({ dataType: () => "bytea" });
/**
 * Images a demo visitor uploads, stored inside their sandbox and served by
 * /uploads/[key], so no bucket is needed and nothing outlives the sandbox.
 * Always empty in public.
 */
export const sandboxUploads = pgTable("sandbox_uploads", {
  key: text("key").primaryKey(), bytes: bytea("bytes").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [check("sandbox_uploads_key_check", sql`${t.key} ~ '^sbx-[a-zA-Z0-9-]+[.]webp$'`)]);

/**
 * Which tables a demo sandbox copies. Store data is copied; auth, rate limits
 * and the sandbox registry stay in `public` only. tests/sandbox.test.ts fails
 * if a table is added to this file without being listed in one of the two.
 */
export const sandboxTables = [
  brands, collections, products, productVariants, productImages, features, productFeatures,
  customers, orders, orderItems, orderReturns, orderReturnItems, orderEvents, banners, homepageSections, staticPages, settings,
  coupons, reviews, sandboxUploads,
] as const;
export const publicOnlyTables = [
  user, session, account, verification, rateLimits, demoSandboxes,
  moneyAccounts, capitalHolders, holderProfitShares, expenseCategories, ledgerEntries,
] as const;
/** Sequences a sandbox gets its own copy of. */
export const sandboxSequences = [orderNumberSequence] as const;

export const brandsRelations = relations(brands, ({ many }) => ({ products: many(products) }));
export const productsRelations = relations(products, ({ one, many }) => ({
  brand: one(brands, { fields: [products.brandId], references: [brands.id] }), variants: many(productVariants), images: many(productImages),
  features: many(productFeatures), reviews: many(reviews),
}));
export const featuresRelations = relations(features, ({ many }) => ({ products: many(productFeatures) }));
export const productFeaturesRelations = relations(productFeatures, ({ one }) => ({
  product: one(products, { fields: [productFeatures.productId], references: [products.id] }),
  feature: one(features, { fields: [productFeatures.featureId], references: [features.id] }),
}));
export const productVariantsRelations = relations(productVariants, ({ one, many }) => ({ product: one(products, { fields: [productVariants.productId], references: [products.id] }), orderItems: many(orderItems) }));
export const productImagesRelations = relations(productImages, ({ one }) => ({ product: one(products, { fields: [productImages.productId], references: [products.id] }) }));
export const customersRelations = relations(customers, ({ many }) => ({ orders: many(orders) }));
export const ordersRelations = relations(orders, ({ one, many }) => ({ customer: one(customers, { fields: [orders.customerId], references: [customers.id] }), items: many(orderItems), returns: many(orderReturns), events: many(orderEvents) }));
export const orderItemsRelations = relations(orderItems, ({ one, many }) => ({ order: one(orders, { fields: [orderItems.orderId], references: [orders.id] }), product: one(products, { fields: [orderItems.productId], references: [products.id] }), variant: one(productVariants, { fields: [orderItems.variantId], references: [productVariants.id] }), returnItems: many(orderReturnItems) }));
export const orderReturnsRelations = relations(orderReturns, ({ one, many }) => ({ order: one(orders, { fields: [orderReturns.orderId], references: [orders.id] }), items: many(orderReturnItems) }));
export const orderReturnItemsRelations = relations(orderReturnItems, ({ one }) => ({ orderReturn: one(orderReturns, { fields: [orderReturnItems.returnId], references: [orderReturns.id] }), orderItem: one(orderItems, { fields: [orderReturnItems.orderItemId], references: [orderItems.id] }) }));
export const orderEventsRelations = relations(orderEvents, ({ one }) => ({ order: one(orders, { fields: [orderEvents.orderId], references: [orders.id] }) }));
export const reviewsRelations = relations(reviews, ({ one }) => ({ product: one(products, { fields: [reviews.productId], references: [products.id] }) }));
export const userRelations = relations(user, ({ many }) => ({ sessions: many(session), accounts: many(account) }));
export const sessionRelations = relations(session, ({ one }) => ({ user: one(user, { fields: [session.userId], references: [user.id] }) }));
export const accountRelations = relations(account, ({ one }) => ({ user: one(user, { fields: [account.userId], references: [user.id] }) }));
