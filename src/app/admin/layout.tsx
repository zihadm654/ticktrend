import { connection } from "next/server";
import "./admin.css";
export const metadata = {
  title: "Administration",
  robots: { index: false, follow: false },
};
// Admin is authenticated and request-bound: never prerender a static shell.
export const instant = false;
export default async function Layout({ children }: { children: React.ReactNode }) {
  // Read the request before any auth/database work so builds need no DB.
  await connection();
  return <div className="admin-root">{children}</div>;
}
