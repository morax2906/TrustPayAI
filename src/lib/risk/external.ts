import type { WeightedSignal } from "./schema";

/**
 * Network lookups for URLs: domain age (RDAP) and Google Safe Browsing.
 * Every lookup has a short timeout. No data or an error means "unknown", never a signal.
 */

export type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

const TIMEOUT_MS = 2500;
const NEW_DOMAIN_DAYS = 30;
const MAX_DOMAINS = 3;

// Second-level suffixes where the registrable domain has three labels.
const SECOND_LEVEL = new Set([
  "com.vn", "net.vn", "org.vn", "edu.vn", "gov.vn", "ac.vn", "info.vn", "biz.vn", "name.vn", "pro.vn", "health.vn",
  "co.uk", "org.uk", "com.au", "com.cn", "com.sg", "com.my", "co.jp", "co.kr", "co.th", "com.ph",
]);

export function toHost(raw: string): string | null {
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Registrable domain ("a.b.example.com.vn" -> "example.com.vn"). Null for IPs and bad hosts. */
export function registrableDomain(host: string): string | null {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || !/^[a-z0-9.-]+$/.test(host)) return null;
  const labels = host.split(".").filter(Boolean);
  if (labels.length < 2) return null;
  const take = SECOND_LEVEL.has(labels.slice(-2).join(".")) ? 3 : 2;
  return labels.length >= take ? labels.slice(-take).join(".") : null;
}

async function withTimeout(fetchFn: FetchFn, url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

type RdapEvent = { eventAction?: unknown; eventDate?: unknown };

/** Registration date from RDAP, or null when the registry has no RDAP data (for example .vn). */
export async function rdapRegistrationDate(domain: string, fetchFn: FetchFn, timeoutMs = TIMEOUT_MS): Promise<Date | null> {
  const res = await withTimeout(fetchFn, `https://rdap.org/domain/${encodeURIComponent(domain)}`, {
    // rdap.org rejects requests without a User-Agent (HTTP 403).
    headers: { accept: "application/rdap+json", "user-agent": "TrustPayAI/0.1 (scam-risk checker)" },
    redirect: "follow",
  }, timeoutMs);
  if (!res.ok) return null;
  const body = (await res.json()) as { events?: unknown };
  if (!Array.isArray(body.events)) return null;
  const reg = (body.events as RdapEvent[]).find((e) => e.eventAction === "registration");
  if (typeof reg?.eventDate !== "string") return null;
  const date = new Date(reg.eventDate);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** URL sent to Safe Browsing: query and fragment dropped, since they can hold tokens. */
export function stripUrl(raw: string): string | null {
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    return `${u.protocol}//${u.host}${u.pathname}`;
  } catch {
    return null;
  }
}

type SbMatch = { threatType?: unknown; threat?: { url?: unknown } };

/** Threat type per URL, from the Safe Browsing v4 Lookup API. */
export async function safeBrowsingMatches(
  urls: string[],
  key: string,
  fetchFn: FetchFn,
  timeoutMs = TIMEOUT_MS
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (urls.length === 0) return out;
  const res = await withTimeout(fetchFn, `https://safebrowsing.googleapis.com/v4/threatMatches:find?key=${encodeURIComponent(key)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client: { clientId: "trustpay-ai", clientVersion: "0.1.0" },
      threatInfo: {
        threatTypes: ["MALWARE", "SOCIAL_ENGINEERING", "UNWANTED_SOFTWARE", "POTENTIALLY_HARMFUL_APPLICATION"],
        platformTypes: ["ANY_PLATFORM"],
        threatEntryTypes: ["URL"],
        threatEntries: urls.map((url) => ({ url })),
      },
    }),
  }, timeoutMs);
  if (!res.ok) return out;
  const body = (await res.json()) as { matches?: unknown };
  if (!Array.isArray(body.matches)) return out;
  for (const m of body.matches as SbMatch[]) {
    if (typeof m.threat?.url === "string" && typeof m.threatType === "string") out.set(m.threat.url, m.threatType);
  }
  return out;
}

const THREAT_LABEL: Record<string, string> = {
  SOCIAL_ENGINEERING: "lừa đảo (phishing)",
  MALWARE: "mã độc",
  UNWANTED_SOFTWARE: "phần mềm không mong muốn",
  POTENTIALLY_HARMFUL_APPLICATION: "ứng dụng có hại",
};

function formatDateVi(d: Date): string {
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
}

/** Runs RDAP and Safe Browsing in parallel for up to MAX_DOMAINS domains. Never throws. */
export async function checkUrlsExternally(
  rawUrls: string[],
  opts: { fetchFn?: FetchFn; safeBrowsingKey?: string; now?: Date; timeoutMs?: number } = {}
): Promise<WeightedSignal[]> {
  const fetchFn = opts.fetchFn ?? fetch;
  const key = opts.safeBrowsingKey ?? process.env.SAFE_BROWSING_API_KEY;
  const now = opts.now ?? new Date();
  const timeoutMs = opts.timeoutMs ?? TIMEOUT_MS;

  const domains = Array.from(
    new Set(rawUrls.map(toHost).map((h) => (h ? registrableDomain(h) : null)).filter((d): d is string => Boolean(d)))
  ).slice(0, MAX_DOMAINS);
  const sbUrls = Array.from(new Set(rawUrls.map(stripUrl).filter((u): u is string => Boolean(u)))).slice(0, 20);

  const [ages, sb] = await Promise.all([
    Promise.all(domains.map((d) => rdapRegistrationDate(d, fetchFn, timeoutMs).catch(() => null))),
    key ? safeBrowsingMatches(sbUrls, key, fetchFn, timeoutMs).catch(() => new Map<string, string>()) : new Map<string, string>(),
  ]);

  const out: WeightedSignal[] = [];
  const firstHit = Array.from(sb.entries())[0];
  if (firstHit) {
    const [url, type] = firstHit;
    out.push({
      code: "safe_browsing_match",
      label: "Google Safe Browsing đã đánh dấu liên kết này là nguy hiểm",
      weight: 60,
      evidence: `Google Safe Browsing xếp ${url} vào nhóm ${THREAT_LABEL[type] ?? type}.`.slice(0, 500),
    });
  }
  // One signal for the youngest new domain.
  let y: { domain: string; date: Date; days: number } | null = null;
  for (let i = 0; i < domains.length; i++) {
    const date = ages[i];
    if (!date) continue;
    const days = Math.floor((now.getTime() - date.getTime()) / 86_400_000);
    if (days >= 0 && days < NEW_DOMAIN_DAYS && (!y || days < y.days)) y = { domain: domains[i], date, days };
  }
  if (y) {
    out.push({
      code: "new_domain",
      label: `Tên miền mới đăng ký (dưới ${NEW_DOMAIN_DAYS} ngày)`,
      weight: 25,
      evidence: `Tên miền ${y.domain} đăng ký ngày ${formatDateVi(y.date)} (${y.days} ngày trước), theo RDAP.`,
    });
  }
  return out;
}