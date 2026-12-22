import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { proxy, config } from "../src/proxy";
import { basePolicy, pagePolicy, staticPagePolicy } from "../src/lib/csp";

const policyNonce = (policy: string | null) => policy?.match(/'nonce-([^']+)'/)?.[1];

test("storefront pages get the static script policy and no per-request nonce", async () => {
  const response = await proxy(new NextRequest("http://localhost/products"));
  const policy = response.headers.get("content-security-policy");
  assert.equal(policy, staticPagePolicy());
  assert.ok(policy!.startsWith(`${basePolicy}; script-src 'self' 'unsafe-inline'`));
  assert.equal(policyNonce(policy), undefined);
  assert.equal(response.headers.get("x-middleware-request-x-nonce"), null);
});

test("admin pages get a fresh script nonce, passed to rendering and the browser", async () => {
  const first = await proxy(new NextRequest("http://localhost/admin/login"));
  const second = await proxy(new NextRequest("http://localhost/admin/login"));
  const nonce = policyNonce(first.headers.get("content-security-policy"));
  assert.ok(nonce && nonce.length >= 24);
  assert.notEqual(policyNonce(second.headers.get("content-security-policy")), nonce);
  // One header on page responses, so it must carry the base directives too.
  assert.ok(first.headers.get("content-security-policy")!.startsWith(`${basePolicy}; script-src 'self' 'nonce-`));
  assert.match(first.headers.get("content-security-policy")!, /'strict-dynamic'$/);
  // Next reads the nonce from the forwarded request headers.
  assert.equal(first.headers.get("x-middleware-request-x-nonce"), nonce);
  assert.match(first.headers.get("x-middleware-request-content-security-policy") ?? "", new RegExp(`nonce-${nonce!.replace(/[+/=]/g, "\\$&")}`));
});

test("the admin still redirects without a session cookie", async () => {
  const redirect = await proxy(new NextRequest("http://localhost/admin/orders"));
  assert.equal(redirect.status, 307);
  assert.equal(new URL(redirect.headers.get("location")!).pathname, "/admin/login");
});

test("the admin policy never allows eval or inline scripts in production, and storefront keeps SRI-compatible static CSP", () => {
  assert.doesNotMatch(pagePolicy("n"), /unsafe/);
  assert.match(staticPagePolicy(), /script-src 'self' 'unsafe-inline'/);
  assert.doesNotMatch(staticPagePolicy(), /unsafe-eval/);
  const source = new RegExp(`^${config.matcher[0].source}$`);
  for (const path of ["/", "/products/cedar-interval", "/admin", "/demo", "/wishlist"]) assert.ok(source.test(path), path);
  for (const path of ["/api/search/suggest", "/_next/static/chunks/a.js", "/_next/image", "/uploads/sbx-1.webp", "/robots.txt", "/seed/a.svg", "/favicon.ico"])
    assert.ok(!source.test(path), path);
});
