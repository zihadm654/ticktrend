import { eq } from "drizzle-orm";
import { db, type DbExecutor } from "@/db";
import { settings } from "@/db/schema";
import { ledgerDate } from "./schema";

/** One settings row holds the date the books begin; no schema change needed. */
export const GO_LIVE_SETTING_KEY = "accounting.goLiveDate";

/** The go-live date as YYYY-MM-DD, or null while the section is still unset. */
export async function getGoLiveDate(executor: DbExecutor = db): Promise<string | null> {
  const [row] = await executor
    .select({ value: settings.value })
    .from(settings)
    .where(eq(settings.key, GO_LIVE_SETTING_KEY))
    .limit(1);
  const parsed = ledgerDate.safeParse(row?.value);
  return parsed.success ? parsed.data : null;
}
