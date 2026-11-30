import { SHORTENERS, extractUrls, isOfficialBrandHost, type WeightedSignal } from "./heuristic";
import type { AnalyzeRequest } from "./schema";

/**
 * Network detectors for the deterministic layer: domain age via RDAP and Google Safe Browsing.
 * Every call has a short timeout and runs in parallel. Any failure (no data, timeout, bad response)
 * produces no signal: "unknown" is never treated as evidence of risk.
 *
 * RDAP goes straight to the TLD registry found through the IANA bootstrap file. The public proxy
 * rdap.org is not used because it answers 403 to automated clients.
 *
 * Privacy: Safe Browsing receives the URLs found in the content without query or fragment,
 * RDAP receives only the domain.
 * The message text itself is never sent.
 */

export type NetworkOptions = {
  fetchImpl?: typeof fetch;
  /** Defaults to SAFE_BROWSING_API_KEY. Without a key the Safe Browsing check is skipped. */
  safeBrowsingKey?: string;
  timeoutMs?: number;
  now?: Date;
};

const DEFAULT_TIMEOUT_MS = 2000;
const MAX_RDAP_DOMAINS = 3;
const MAX_SB_URLS = 10;
const DAY_MS = 86_400_000;
const SB_ENDPOINT = "https://safebrowsing.googleapis.com/v4/threatMatches:find";
const BOOTSTRAP_URL = "https://data.iana.org/rdap/dns.json";
const SLD_WITH_CCTLD = new Set(["com", "net", "org", "gov", "edu", "co", "ac"]);

/** Registrable domain of a host: "a.b.example.com" -> "example.com", "x.example.com.vn" -> "example.com.vn". */
export function registrableDomain(host: string): string | null {
  if (!/^[a-z0-9.-]+$/.test(host)) return null;
  const labels = host.split(".").filter(Boolean);
  if (labels.length < 2) return null;
  const tld = labels[labels.length - 1];
  const sld = labels[labels.length - 2];
  const take = tld.length === 2 && SLD_WITH_CCTLD.has(sld) && labels.length >= 3 ? 3 : 2;
  return labels.slice(-take).join(".");
}

function hostsOf(urls: string[]): Array<{ url: string; host: string }> {
  const out: Array<{ url: string; host: string }> = [];
  for (const raw of urls) {
    try {
      const url = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
      const u = new URL(url);
      if (u.protocol !== "http:" && u.protocol !== "https:") continue;
      out.push({ url: u.href, host: u.hostname.toLowerCase() });
    } catch {
      /* not a URL */
    }
  }
  return out;
}

/** Maps a TLD to its registry's RDAP base URL, using the IANA bootstrap file (cached per process). */
let bootstrap: { at: number; byTld: Promise<Map<string, string>> } | null = null;
const BOOTSTRAP_TTL_MS = 24 * 3_600_000;

/** Test hook: forget the cached IANA bootstrap. */
export function resetRdapBootstrap(): void {
  bootstrap = null;
}

async function loadBootstrap(f: typeof fetch, signal: AbortSignal): Promise<Map<string, string>> {
  const res = await f(BOOTSTRAP_URL, { signal });
  if (!res.ok) throw new Error("bootstrap unavailable");
  const body = (await res.json()) as { services?: unknown };
  if (!Array.isArray(body.services)) throw new Error("bootstrap malformed");
  const byTld = new Map<string, string>();
  for (const svc of body.services) {
    const [tlds, urls] = svc as [unknown, unknown];
    if (!Array.isArray(tlds) || !Array.isArray(urls)) continue;
    const base = urls.find((u): u is string => typeof u === "string" && u.startsWith("https://"));
    if (base) for (const t of tlds) if (typeof t === "string") byTld.set(t.toLowerCase(), base.endsWith("/") ? base : `${base}/`);
  }
  return byTld;
}

async function rdapBase(tld: string, f: typeof fetch, signal: AbortSignal): Promise<string | null> {
  if (!bootstrap || Date.now() - bootstrap.at > BOOTSTRAP_TTL_MS) {
    // Concurrent lookups share one request. A failed load is dropped so the next scan retries.
    const entry = { at: Date.now(), byTld: loadBootstrap(f, signal) };
    bootstrap = entry;
    entry.byTld.catch(() => {
      if (bootstrap === entry) bootstrap = null;
    });
  }
  return (await bootstrap.byTld).get(tld) ?? null;
}

async function rdapRegistration(domain: string, f: typeof fetch, timeoutMs: number): Promise<Date | null> {
  // One deadline covers both the bootstrap lookup and the registry query.
  const signal = AbortSignal.timeout(timeoutMs);
  const base = await rdapBase(domain.slice(domain.lastIndexOf(".") + 1), f, signal);
  // No RDAP service for this TLD (for example .vn): the age is unknown.
  if (!base) return null;
  const res = await f(`${base}domain/${encodeURIComponent(domain)}`, {
    headers: { accept: "application/rdap+json, application/json" },
    signal,
  });
  if (!res.ok) return null;
  const body: unknown = await res.json();
  const events = (body as { events?: unknown }).events;
  if (!Array.isArray(events)) return null;
  const reg = events.find(
    (e): e is { eventAction: string; eventDate: string } =>
      typeof e === "object" && e !== null && (e as { eventAction?: unknown }).eventAction === "registration"
  );
  if (!reg || typeof reg.eventDate !== "string") return null;
  const d = new Date(reg.eventDate);
  return Number.isNaN(d.getTime()) ? null : d;
}

async function domainAgeSignal(
  domains: string[],
  f: typeof fetch,
  timeoutMs: number,
  now: Date
): Promise<WeightedSignal | null> {
  const results = await Promise.allSettled(domains.map((d) => rdapRegistration(d, f, timeoutMs)));
  let youngest: { domain: string; date: Date; days: number } | null = null;
  results.forEach((r, i) => {
    if (r.status !== "fulfilled" || !r.value) return;
    const days = Math.floor((now.getTime() - r.value.getTime()) / DAY_MS);
    if (days < 0) return; // A date in the future is bad data, not a signal.
    if (!youngest || days < youngest.days) youngest = { domain: domains[i], date: r.value, days };
  });
  const y = youngest as { domain: string; date: Date; days: number } | null;
  if (!y || y.days >= 90) return null;
  const registered = y.date.toISOString().slice(0, 10);
  return y.days < 30
    ? { code: "new_domain", label: "Tên miền mới đăng ký (dưới 30 ngày)", weight: 30, evidence: `${y.domain} đăng ký ngày ${registered} (${y.days} ngày trước, theo RDAP)` }
    : { code: "new_domain", label: "Tên miền đăng ký chưa tới 90 ngày", weight: 15, evidence: `${y.domain} đăng ký ngày ${registered} (${y.days} ngày trước, theo RDAP)` };
}

const THREAT_LABEL: Record<string, string> = {
  MALWARE: "phần mềm độc hại",
  SOCIAL_ENGINEERING: "lừa đảo / giả mạo",
  UNWANTED_SOFTWARE: "phần mềm không mong muốn",
  POTENTIALLY_HARMFUL_APPLICATION: "ứng dụng có hại",
};

async function safeBrowsingSignal(
  urls: string[],
  key: string,
  f: typeof fetch,
  timeoutMs: number
): Promise<WeightedSignal | null> {
  // The key travels in the query string, so errors from this call must never be surfaced or logged.
  const res = await f(`${SB_ENDPOINT}?key=${encodeURIComponent(key)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client: { clientId: "trustpay-ai", clientVersion: "1.0" },
      threatInfo: {
        threatTypes: Object.keys(THREAT_LABEL),
        platformTypes: ["ANY_PLATFORM"],
        threatEntryTypes: ["URL"],
        threatEntries: urls.map((url) => ({ url })),
      },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) return null;
  const body: unknown = await res.json();
  const matches = (body as { matches?: unknown }).matches;
  if (!Array.isArray(matches)) return null;
  for (const m of matches) {
    const threatType = (m as { threatType?: unknown }).threatType;
    const url = (m as { threat?: { url?: unknown } }).threat?.url;
    // Only trust matches for URLs we actually sent.
    if (typeof threatType !== "string" || typeof url !== "string" || !urls.includes(url)) continue;
    return {
      code: "safe_browsing_match",
      label: "Google Safe Browsing đã đánh dấu liên kết này là nguy hiểm",
      weight: 70,
      evidence: `Google Safe Browsing: ${THREAT_LABEL[threatType] ?? threatType} (${url})`.slice(0, 500),
    };
  }
  return null;
}

/**
 * URL sent to Safe Browsing: scheme, host and path only. The query string and fragment often hold
 * tokens or session ids that belong to the user, so they are dropped. Google still matches the
 * host and path expressions it checks for every URL.
 */
export function stripForSafeBrowsing(href: string): string {
  try {
    const u = new URL(href);
    return `${u.protocol}//${u.host}${u.pathname}`;
  } catch {
    return href;
  }
}

/** Runs the network detectors for the URLs in `req`. Never throws. */
export async function networkSignals(req: AnalyzeRequest, opts: NetworkOptions = {}): Promise<WeightedSignal[]> {
  const f = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const key = opts.safeBrowsingKey ?? process.env.SAFE_BROWSING_API_KEY;
  const now = opts.now ?? new Date();

  const targets = hostsOf(extractUrls(req));
  if (targets.length === 0) return [];

  const domains: string[] = [];
  for (const { host } of targets) {
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || SHORTENERS.has(host) || isOfficialBrandHost(host)) continue;
    const d = registrableDomain(host);
    if (d && !domains.includes(d)) domains.push(d);
  }
  const sbUrls = Array.from(new Set(targets.map((t) => stripForSafeBrowsing(t.url)))).slice(0, MAX_SB_URLS);

  const tasks: Array<Promise<WeightedSignal | null>> = [];
  if (domains.length > 0) tasks.push(domainAgeSignal(domains.slice(0, MAX_RDAP_DOMAINS), f, timeoutMs, now));
  if (key) tasks.push(safeBrowsingSignal(sbUrls, key, f, timeoutMs));

  const settled = await Promise.allSettled(tasks);
  const out: WeightedSignal[] = [];
  for (const r of settled) if (r.status === "fulfilled" && r.value) out.push(r.value);
  return out;
}
