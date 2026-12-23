import { Suspense } from "react";
import { io } from "next/cache";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { DemoPanel } from "@/components/demo/demo-controls";
import { TextPageSkeleton } from "@/components/storefront/skeletons";
import { DEMO_REPO_URL } from "@/lib/demo/repo";
import { hasStaleSandboxCookie, requestSandbox } from "@/lib/demo/session";
import { SANDBOX_TTL_MS } from "@/lib/demo/sandbox";
import { env } from "@/lib/env";
import "@/components/demo/demo.css";

export const metadata = { title: "Try the admin", robots: { index: false, follow: false } };

async function DemoContent({ searchParams }: { searchParams: PageProps<"/demo">["searchParams"] }) {
  await io();
  if (!env.DEMO_MODE) notFound();
  const source = await headers();
  const sandbox = await requestSandbox(source);
  const { ended } = await searchParams;
  const hours = SANDBOX_TTL_MS / 3_600_000;
  const renderedAt = new Date().getTime();
  const notices = !sandbox && (
    <>
      {(ended === "1" || hasStaleSandboxCookie(source)) && (
        <p className="callout demo-notice">Your previous demo store has ended and was deleted.</p>
      )}
      {ended === "0" && <p className="callout demo-notice">Your demo store was deleted. Thanks for trying it.</p>}
    </>
  );
  if (env.DEMO_PAUSED && !sandbox)
    return (
      <div className="store-width commerce-page demo-page">
        <h1>Try the admin</h1>
        <p className="muted demo-lede">
          The live demo is paused for now, but you can still browse the store. To try the admin, run the whole
          store on your own machine: it needs no accounts or configuration.
        </p>
        {notices}
        <div className="demo-start">
          <a className="button primary lg" href={DEMO_REPO_URL} target="_blank" rel="noreferrer">
            Get it on GitHub
          </a>
        </div>
      </div>
    );
  return (
    <div className="store-width commerce-page demo-page">
      <h1>Try the admin</h1>
      <p className="muted demo-lede">
        Get your own copy of this store for {hours} hours. Edit products, confirm and ship orders, rearrange the
        homepage, then see the result in the shop. Nobody else sees your changes.
      </p>
      {notices}
      {env.DEMO_PAUSED && sandbox && (
        <p className="callout demo-notice">
          New demo stores are paused for now. Your existing demo keeps running until it expires.
        </p>
      )}
      <DemoPanel running={sandbox?.expiresAt.toISOString() ?? null} renderedAt={renderedAt} paused={env.DEMO_PAUSED} />
      <ul className="demo-points">
        <li>
          <strong>Private</strong>
          <p>Your changes appear only for you: in this browser, or wherever you sign in with your demo login.</p>
        </li>
        <li>
          <strong>Gone in {hours} hours</strong>
          <p>Your copy, your demo login and anything you typed are deleted automatically. You can end it sooner.</p>
        </li>
        <li>
          <strong>Make things up</strong>
          <p>Use invented names and phone numbers. Nothing is sent anywhere: order alerts stay in the server log.</p>
        </li>
      </ul>
    </div>
  );
}

export default function Page({ searchParams }: PageProps<"/demo">) {
  return (
    <Suspense fallback={<TextPageSkeleton />}>
      <DemoContent searchParams={searchParams} />
    </Suspense>
  );
}
