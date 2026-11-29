import assert from "node:assert/strict";
import { test } from "node:test";
import { checkUrlsExternally, registrableDomain, stripUrl, type FetchFn } from "./external";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

test("registrableDomain handles .com.vn and rejects IPs", () => {
  assert.equal(registrableDomain("a.b.vietcombank.com.vn"), "vietcombank.com.vn");
  assert.equal(registrableDomain("login.m0m0.vn.xyz"), "vn.xyz");
  assert.equal(registrableDomain("1.2.3.4"), null);
});

test("stripUrl drops query and fragment", () => {
  assert.equal(stripUrl("https://x.top/login?token=abc#f"), "https://x.top/login");
});

test("young domain from RDAP and a Safe Browsing match become signals", async () => {
  const now = new Date("2026-11-29T00:00:00Z");
  const fetchFn: FetchFn = async (url) => {
    if (url.startsWith("https://rdap.org/")) {
      return json({ events: [{ eventAction: "registration", eventDate: "2026-11-20T00:00:00Z" }] });
    }
    return json({ matches: [{ threatType: "SOCIAL_ENGINEERING", threat: { url: "https://vcb-xacthuc.top/login" } }] });
  };
  const s = await checkUrlsExternally(["https://vcb-xacthuc.top/login?x=1"], { fetchFn, safeBrowsingKey: "k", now });
  assert.deepEqual(s.map((x) => x.code).sort(), ["new_domain", "safe_browsing_match"]);
  assert.match(s.find((x) => x.code === "new_domain")?.evidence ?? "", /9 ngày trước/);
});

test("old domain, missing RDAP data, errors and timeouts give no signal", async () => {
  const now = new Date("2026-11-29T00:00:00Z");
  const old: FetchFn = async () => json({ events: [{ eventAction: "registration", eventDate: "2005-01-01T00:00:00Z" }] });
  assert.deepEqual(await checkUrlsExternally(["https://example.com"], { fetchFn: old, now }), []);

  const notFound: FetchFn = async () => json({}, 404);
  assert.deepEqual(await checkUrlsExternally(["https://shop.com.vn"], { fetchFn: notFound, safeBrowsingKey: "k", now }), []);

  const boom: FetchFn = async () => {
    throw new Error("network");
  };
  assert.deepEqual(await checkUrlsExternally(["https://example.com"], { fetchFn: boom, safeBrowsingKey: "k", now }), []);

  const hang: FetchFn = (_url, init) =>
    new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
  assert.deepEqual(await checkUrlsExternally(["https://example.com"], { fetchFn: hang, now, timeoutMs: 20 }), []);
});

test("no Safe Browsing call without a key", async () => {
  const calls: string[] = [];
  const fetchFn: FetchFn = async (url) => {
    calls.push(url);
    return json({}, 404);
  };
  await checkUrlsExternally(["https://example.com"], { fetchFn, safeBrowsingKey: "" });
  assert.ok(calls.every((u) => u.startsWith("https://rdap.org/")));
});