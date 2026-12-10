import { sql } from "drizzle-orm";
import { z } from "@/lib/zod";
import { db } from "@/db";
import { orders } from "@/db/schema";
import { ADMIN_TIME_ZONE } from "@/lib/admin/format";

/**
 * The revenue-bearing statuses. A new order status must be added here
 * deliberately; by default it will not count as revenue.
 */
export const CONFIRMED_OR_LATER = sql.raw(`('confirmed','packed','shipped','delivered')`);
export const WEEKLY_DAYS = 14;
export const MONTHLY_MONTHS = 12;
const DAY_MS = 86_400_000;
const DHAKA = sql.raw(`'${ADMIN_TIME_ZONE}'`);

export type RevenueRange = "weekly" | "monthly";
export type RevenueUnit = "day" | "month";

export type RevenueBucket = {
  date: Date;
  orders: number;
  revenue: number;
};

export type RevenueSeries = {
  range: RevenueRange;
  unit: RevenueUnit;
  /** Previous period followed by the current period, oldest first. */
  series: RevenueBucket[];
  current: RevenueBucket[];
  previous: RevenueBucket[];
  periodOrders: number;
  periodRevenue: number;
  previousRevenue: number;
  /** Fractional change against the previous period; null when there is nothing to compare with. */
  change: number | null;
};

const dayKey = (date: Date) => date.toLocaleDateString("en-CA", { timeZone: ADMIN_TIME_ZONE });
const monthKey = (date: Date) => dayKey(date).slice(0, 7);

function dhakaMonth(date: Date) {
  const [year, month] = dayKey(date).split("-").map(Number);
  return { year, month };
}

/** Anything other than the exact monthly value keeps the dashboard's default weekly view. */
const revenueRange = z.enum(["weekly", "monthly"]).catch("weekly");
export function parseRevenueRange(value: string | undefined): RevenueRange {
  return revenueRange.parse(value);
}

export async function getRevenueSeries(range: RevenueRange, now: Date): Promise<RevenueSeries> {
  const monthly = range === "monthly";
  const bucketCount = (monthly ? MONTHLY_MONTHS : WEEKLY_DAYS) * 2;
  const { year, month } = dhakaMonth(now);

  // Weekly queries one extra day so every Dhaka day has its full boundary coverage.
  const weeklyStart = new Date(now.getTime() - (bucketCount + 1) * DAY_MS);
  // Pass ISO strings cast to timestamptz: postgres-js does not serialize a bare
  // Date in a raw sql fragment, while PGlite accepts either.
  const nowIso = now.toISOString();
  // The monthly window starts at Dhaka midnight on the first day of the month 23 months back.
  const inWindow = monthly
    ? sql`${orders.createdAt} >= (date_trunc('month', ${nowIso}::timestamptz at time zone ${DHAKA}) - interval '${sql.raw(String(bucketCount - 1))} months') at time zone ${DHAKA}`
    : sql`${orders.createdAt} >= ${weeklyStart.toISOString()}::timestamptz`;
  const bucket = monthly
    ? sql<string>`to_char(date_trunc('month', ${orders.createdAt} at time zone ${DHAKA}), 'YYYY-MM')`
    : sql<string>`to_char((${orders.createdAt} at time zone ${DHAKA})::date, 'YYYY-MM-DD')`;

  const rows = await db
    .select({
      bucket,
      orders: sql<number>`count(*)::int`,
      revenue: sql<number>`coalesce(sum(${orders.total}) filter (where ${orders.status} in ${CONFIRMED_OR_LATER}), 0)::bigint`,
    })
    .from(orders)
    .where(inWindow)
    .groupBy(sql`1`);

  const byBucket = new Map(rows.map((row) => [row.bucket, row]));
  const series = Array.from({ length: bucketCount }, (_, index) => {
    const offset = bucketCount - 1 - index;
    const date = monthly
      ? new Date(Date.UTC(year, month - 1 - offset, 1))
      : new Date(now.getTime() - offset * DAY_MS);
    const row = byBucket.get(monthly ? monthKey(date) : dayKey(date));
    return {
      date,
      orders: Number(row?.orders ?? 0),
      revenue: Number(row?.revenue ?? 0),
    };
  });
  const current = series.slice(bucketCount / 2);
  const previous = series.slice(0, bucketCount / 2);
  const periodOrders = current.reduce((sum, bucket) => sum + bucket.orders, 0);
  const periodRevenue = current.reduce((sum, bucket) => sum + bucket.revenue, 0);
  const previousRevenue = previous.reduce((sum, bucket) => sum + bucket.revenue, 0);
  const change = previousRevenue ? (periodRevenue - previousRevenue) / previousRevenue : null;

  return {
    range,
    unit: monthly ? "month" : "day",
    series,
    current,
    previous,
    periodOrders,
    periodRevenue,
    previousRevenue,
    change,
  };
}
