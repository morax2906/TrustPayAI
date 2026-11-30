import assert from "node:assert/strict";
import { test } from "node:test";
import { analyze } from "./analyze";
import { analyzeHeuristic } from "./heuristic";
import { networkSignals, registrableDomain, resetRdapBootstrap } from "./network";

const NOW = new Date("2026-06-01T00:00:00Z");
const url = (content: string) => ({ type: "url" as const, content });

type Call = { url: string; body?: string };

/** Fake fetch: RDAP answers by domain, Safe Browsing answers with `sb`. Records every call. */
function fakeFetch(opts: { rdap?: Record<string, number | "throw" | { events: unknown }>; sb?: unknown | "throw"; noBootstrap?: boolean }) {
  resetRdapBootstrap();
  const calls: Call[] = [];
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const u = String(input);
    calls.push({ url: u, body: typeof init?.body === "string" ? init.body : undefined });
    if (u === "https://data.iana.org/rdap/dns.json") {
      if (opts.noBootstrap) return new Response("nope", { status: 500 });
      return Response.json({ services: [[["com", "org", "xyz", "net"], ["https://rdap.test/"]]] });
    }
    if (u.startsWith("https://rdap.test/domain/")) {
      const domain = decodeURIComponent(u.slice("https://rdap.test/domain/".length));
      const r = opts.rdap?.[domain];
      if (r === "throw") throw new Error("boom");
      if (r === undefined) return new Response("{}", { status: 404 });
      if (typeof r === "number") {
        return Response.json({ events: [{ eventAction: "registration", eventDate: new Date(NOW.getTime() - r * 86_400_000).toISOString() }] });
      }
      return Response.json(r);
    }
    if (u.startsWith("https://safebrowsing.googleapis.com/")) {
      if (opts.sb === "throw") throw new Error("secret-key-in-url");
      return Response.json(opts.sb ?? {});
    }
    throw new Error(`unexpected fetch ${u}`);
  }) as typeof fetch;
  return { f, calls };
}

test("registrableDomain", () => {
  assert.equal(registrableDomain("a.b.example.com"), "example.com");
  assert.equal(registrableDomain("shop.example.com.vn"), "example.com.vn");
  assert.equal(registrableDomain("evil.xyz"), "evil.xyz");
  assert.equal(registrableDomain("localhost"), null);
  assert.equal(registrableDomain("bad host.com"), null);
});

test("RDAP: a domain registered 5 days ago adds a new_domain signal with the date as evidence", async () => {
  const { f } = fakeFetch({ rdap: { "evil-shop.xyz": 5 } });
  const s = await networkSignals(url("https://evil-shop.xyz/pay"), { fetchImpl: f, now: NOW, safeBrowsingKey: "" });
  assert.equal(s.length, 1);
  assert.equal(s[0].code, "new_domain");
  assert.equal(s[0].weight, 30);
  assert.match(s[0].evidence, /evil-shop\.xyz.*2026-05-27/);
});

test("RDAP: 60 days is a weaker signal, 400 days is none", async () => {
  const mid = await networkSignals(url("https://mid.example.org"), { fetchImpl: fakeFetch({ rdap: { "example.org": 60 } }).f, now: NOW, safeBrowsingKey: "" });
  assert.equal(mid[0]?.weight, 15);
  const old = await networkSignals(url("https://old.example.org"), { fetchImpl: fakeFetch({ rdap: { "example.org": 400 } }).f, now: NOW, safeBrowsingKey: "" });
  assert.deepEqual(old, []);
});

test("RDAP: unknown data (404, throw, no events, future date) is not a signal", async () => {
  const cases: Array<Record<string, number | "throw" | { events: unknown }>> = [{}, { "x.com": "throw" }, { "x.com": { events: [] } }, { "x.com": -10 }];
  for (const rdap of cases) {
    const s = await networkSignals(url("https://x.com"), { fetchImpl: fakeFetch({ rdap }).f, now: NOW, safeBrowsingKey: "" });
    assert.deepEqual(s, []);
  }
});

test("RDAP is skipped for official brand domains, IP hosts and shorteners", async () => {
  const { f, calls } = fakeFetch({});
  const req = { type: "message" as const, content: "https://www.momo.vn http://1.2.3.4/x https://bit.ly/abc" };
  await networkSignals(req, { fetchImpl: f, now: NOW, safeBrowsingKey: "" });
  assert.equal(calls.length, 0);
});

test("RDAP: at most 3 domains are looked up", async () => {
  const { f, calls } = fakeFetch({});
  const req = { type: "message" as const, content: "a1.com a2.com a3.com a4.com a5.com" };
  await networkSignals(req, { fetchImpl: f, now: NOW, safeBrowsingKey: "" });
  assert.equal(calls.filter((c) => c.url.startsWith("https://rdap.test/")).length, 3);
  assert.equal(calls.filter((c) => c.url.includes("data.iana.org")).length, 1, "bootstrap is fetched once and cached");
});

test("RDAP: a TLD without an RDAP service (like .vn) or an unreachable bootstrap is unknown, not a signal", async () => {
  const vn = fakeFetch({});
  assert.deepEqual(await networkSignals(url("https://nhan-qua.com.vn"), { fetchImpl: vn.f, now: NOW, safeBrowsingKey: "" }), []);
  assert.equal(vn.calls.filter((c) => c.url.startsWith("https://rdap.test/")).length, 0);
  const down = fakeFetch({ noBootstrap: true });
  assert.deepEqual(await networkSignals(url("https://evil.xyz"), { fetchImpl: down.f, now: NOW, safeBrowsingKey: "" }), []);
  // A failed bootstrap is not cached: the next scan tries again.
  const ok = fakeFetch({ rdap: { "evil.xyz": 2 } });
  const s = await networkSignals(url("https://evil.xyz"), { fetchImpl: ok.f, now: NOW, safeBrowsingKey: "" });
  assert.equal(s[0]?.code, "new_domain");
});

test("Safe Browsing: a match adds a high-weight signal that cites the threat and URL", async () => {
  const sb = { matches: [{ threatType: "SOCIAL_ENGINEERING", threat: { url: "https://bad.example.net/login" } }] };
  const { f, calls } = fakeFetch({ sb });
  const s = await networkSignals(url("https://bad.example.net/login"), { fetchImpl: f, now: NOW, safeBrowsingKey: "k" });
  const hit = s.find((x) => x.code === "safe_browsing_match");
  assert.ok(hit);
  assert.equal(hit.weight, 70);
  assert.match(hit.evidence, /bad\.example\.net\/login/);
  const sbCall = calls.find((c) => c.url.includes("safebrowsing"));
  assert.ok(sbCall?.body?.includes("bad.example.net"));
});

test("Safe Browsing: query string and fragment are not sent", async () => {
  const sb = { matches: [{ threatType: "SOCIAL_ENGINEERING", threat: { url: "https://bad.example.net/login" } }] };
  const { f, calls } = fakeFetch({ sb });
  const s = await networkSignals(url("https://bad.example.net/login?session=abc123&otp=999#frag"), {
    fetchImpl: f,
    now: NOW,
    safeBrowsingKey: "k",
  });
  assert.ok(s.some((x) => x.code === "safe_browsing_match"));
  const body = calls.find((c) => c.url.includes("safebrowsing"))?.body ?? "";
  assert.ok(body.includes("https://bad.example.net/login"));
  assert.ok(!body.includes("abc123") && !body.includes("otp=") && !body.includes("frag"));
});

test("Safe Browsing: no key means no call; empty reply, error and unsent URL produce no signal", async () => {
  const none = fakeFetch({});
  assert.deepEqual(await networkSignals(url("https://a.example.net"), { fetchImpl: none.f, now: NOW, safeBrowsingKey: "" }).then((s) => s.filter((x) => x.code === "safe_browsing_match")), []);
  assert.equal(none.calls.filter((c) => c.url.includes("safebrowsing")).length, 0);

  for (const sb of [{}, "throw" as const, { matches: [{ threatType: "MALWARE", threat: { url: "https://other.example/" } }] }]) {
    const s = await networkSignals(url("https://a.example.net"), { fetchImpl: fakeFetch({ sb }).f, now: NOW, safeBrowsingKey: "k" });
    assert.equal(s.some((x) => x.code === "safe_browsing_match"), false);
  }
});

test("a failing network never leaks the API key into signals", async () => {
  const s = await networkSignals(url("https://a.example.net"), { fetchImpl: fakeFetch({ sb: "throw" }).f, now: NOW, safeBrowsingKey: "TOPSECRET" });
  assert.ok(!JSON.stringify(s).includes("TOPSECRET"));
});

test("a slow endpoint is cut off by the timeout", async () => {
  const slow = ((_i: string | URL | Request, init?: RequestInit) =>
    new Promise((_res, rej) => {
      const keepAlive = setTimeout(() => {}, 1000);
      init?.signal?.addEventListener("abort", () => {
        clearTimeout(keepAlive);
        rej(new Error("aborted"));
      });
    })) as typeof fetch;
  const t0 = Date.now();
  const s = await networkSignals(url("https://slow.example.net"), { fetchImpl: slow, now: NOW, safeBrowsingKey: "k", timeoutMs: 50 });
  assert.deepEqual(s, []);
  assert.ok(Date.now() - t0 < 1000);
});

test("analyze merges network signals into score and level; without opt-in it makes no network call", async () => {
  const { f, calls } = fakeFetch({ rdap: { "evil-shop.xyz": 3 } });
  const offline = await analyze(url("https://evil-shop.xyz/pay"), { allowLlm: false });
  assert.equal(calls.length, 0);
  assert.ok(!offline.signals.some((s) => s.code === "new_domain"));

  const online = await analyze(url("https://evil-shop.xyz/pay"), { allowLlm: false, network: { fetchImpl: f, now: NOW, safeBrowsingKey: "" } });
  assert.ok(online.signals.some((s) => s.code === "new_domain"));
  assert.ok(online.score > offline.score);
  assert.equal(online.model, "heuristic");
});

test("analyze falls back to heuristics when every network call fails", async () => {
  const dead = (async () => {
    throw new Error("offline");
  }) as typeof fetch;
  const r = await analyze(url("https://evil-shop.xyz/pay"), { allowLlm: false, network: { fetchImpl: dead, safeBrowsingKey: "k" } });
  assert.deepEqual(r, analyzeHeuristic(url("https://evil-shop.xyz/pay")));
});

test("Safe Browsing match alone makes a message high risk", async () => {
  const sb = { matches: [{ threatType: "MALWARE", threat: { url: "https://files.example.net/app.apk" } }] };
  const r = await analyze(
    { type: "message", content: "Tải ứng dụng tại https://files.example.net/app.apk" },
    { allowLlm: false, network: { fetchImpl: fakeFetch({ sb }).f, now: NOW, safeBrowsingKey: "k" } }
  );
  assert.equal(r.level, "high");
  assert.ok(r.signals.some((s) => s.code === "safe_browsing_match"));
});
