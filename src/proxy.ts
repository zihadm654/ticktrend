import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";
import { storeConfig } from "../store.config";
import { pagePolicy, staticPagePolicy } from "./lib/csp";
import { withRequestHeaders } from "./db/sandbox-router";
import {
  brandExists,
  collectionExists,
  productExists,
  staticPageExists,
} from "./lib/catalog/exists";
import { env } from "./lib/env";

/**
 * Admin pages are dynamic and get a fresh script nonce: only Next's own
 * scripts (which it tags with the nonce) and what they load may run. Storefront
 * pages are static shells and use the static CSP from src/lib/csp.ts.
 */
function withScriptPolicy(request: NextRequest, response?: (headers: Headers) => NextResponse) {
  const nonce = btoa(crypto.randomUUID());
  const policy = pagePolicy(nonce);
  // Next reads the nonce from the request's policy while rendering.
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", policy);
  const result = response ? response(headers) : NextResponse.next({ request: { headers } });
  result.headers.set("Content-Security-Policy", policy);
  return result;
}

function withStaticPolicy(response: NextResponse) {
  response.headers.set("Content-Security-Policy", staticPagePolicy());
  return response;
}

function missingResource(request: NextRequest, path = "/_missing-resource") {
  return withStaticPolicy(
    NextResponse.rewrite(new URL(path, request.url), { status: 404 }),
  );
}

/** Existence check before streaming starts, so a missing slug returns HTTP 404. */
async function resourceExists(request: NextRequest, pathname: string) {
  const match = pathname.match(/^\/(products|brands|c|pages)\/([^/]+)$/);
  if (!match) return true;
  let slug: string;
  try {
    slug = decodeURIComponent(match[2]);
  } catch {
    return false;
  }
  return withRequestHeaders(request.headers, async () => {
    switch (match[1]) {
      case "products":
        return productExists(slug);
      case "brands":
        return brandExists(slug);
      case "c":
        return collectionExists(slug);
      default:
        return staticPageExists(slug);
    }
  });
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isAdmin = pathname === "/admin" || pathname.startsWith("/admin/");
  // Disabled features 404 before any rendering; the page's own notFound() is
  // the second line of defence.
  if (pathname === "/wishlist" || pathname.startsWith("/wishlist/")) {
    if (!storeConfig.features.wishlist) {
      return missingResource(request, "/_feature-disabled");
    }
  } else if (pathname === "/demo" || pathname === "/demo/resume") {
    if (!env.DEMO_MODE) return missingResource(request);
  } else if (pathname.startsWith("/admin") && pathname !== "/admin/login" && !getSessionCookie(request)) {
    return NextResponse.redirect(new URL("/admin/login", request.url));
  }
  if (
    !isAdmin &&
    (request.method === "GET" || request.method === "HEAD") &&
    !(await resourceExists(request, pathname))
  ) {
    return missingResource(request);
  }
  return isAdmin ? withScriptPolicy(request) : withStaticPolicy(NextResponse.next());
}

export const config = {
  matcher: [
    {
      // Pages only: not APIs, build assets, images, uploads or files with an extension.
      source: "/((?!api|_next/static|_next/image|uploads/|favicon.ico|.*\\.[a-zA-Z0-9]+$).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
