import { connection } from "next/server";

/**
 * Exclude a Route Handler or metadata route from prerendering: Cache Components
 * throws to bail out when a request-time API runs during a build, and a
 * `try/catch` meant for runtime failures would swallow it. Calls to Next's
 * request APIs in plain Node tests (NODE_ENV=test) are skipped so those tests
 * can invoke handlers directly.
 */
export async function awaitRequest() {
  if (process.env.NODE_ENV === "test") return;
  await connection();
}
