import { Suspense } from "react";
import { io } from "next/cache";
import { notFound } from "next/navigation";
import { ResumeDemo } from "@/components/demo/demo-controls";
import { TextPageSkeleton } from "@/components/storefront/skeletons";
import { env } from "@/lib/env";
import "@/components/demo/demo.css";

export const metadata = { title: "Opening your demo store", robots: { index: false, follow: false } };

async function ResumeContent() {
  await io();
  if (!env.DEMO_MODE) notFound();
  return (
    <div className="store-width commerce-page demo-page">
      <h1>Your demo store</h1>
      <ResumeDemo />
    </div>
  );
}

/** requireAdmin sends a signed-in demo visitor here when this browser has no sandbox cookie yet. */
export default function Page() {
  return (
    <Suspense fallback={<TextPageSkeleton />}>
      <ResumeContent />
    </Suspense>
  );
}
