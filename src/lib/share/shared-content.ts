/**
 * Content shared into TrustPay from another Android app (Web Share Target).
 * Pure helpers, safe for both server and client.
 */

export const SHARED_STORAGE_KEY = "trustpay_shared_content_v1";
export const SHARED_MAX_LEN = 5000;
/** Shared content older than this is ignored (for example a tab left open). */
export const SHARED_TTL_MS = 10 * 60 * 1000;

export type SharedType = "message" | "url";
export type SharedPayload = { type: SharedType; content: string; at: number };

const ONLY_URL = /^(?:https?:\/\/|www\.)\S+$/i;

/**
 * Joins the share fields. Apps fill them differently: SMS puts everything in `text`,
 * browsers send the page title plus `url` (sometimes the URL arrives inside `text`).
 */
export function buildSharedContent(fields: { title?: string | null; text?: string | null; url?: string | null }): {
  type: SharedType;
  content: string;
} | null {
  const title = (fields.title ?? "").trim();
  const text = (fields.text ?? "").trim();
  const url = (fields.url ?? "").trim();
  const parts: string[] = [];
  // Titles from browsers repeat the page name; keep it only when there is no other text.
  if (text) parts.push(text);
  else if (title && !url) parts.push(title);
  if (url && !text.includes(url)) parts.push(url);
  const content = parts.join("\n").replace(/\u0000/g, "").slice(0, SHARED_MAX_LEN).trim();
  if (!content) return null;
  return { type: ONLY_URL.test(content) ? "url" : "message", content };
}

/** Reads and validates a stored payload. Returns null when missing, malformed or expired. */
export function parseSharedPayload(raw: string | null, now = Date.now()): SharedPayload | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<SharedPayload>;
    if ((v.type !== "message" && v.type !== "url") || typeof v.content !== "string" || typeof v.at !== "number") return null;
    if (!v.content.trim() || now - v.at > SHARED_TTL_MS || v.at > now + 60_000) return null;
    return { type: v.type, content: v.content.slice(0, SHARED_MAX_LEN), at: v.at };
  } catch {
    return null;
  }
}

/** Where to go after the share is stored. Signed-out users log in first, then land on the scanner. */
export function shareRedirectTarget(signedIn: boolean): string {
  const scan = "/scan?from=share";
  return signedIn ? scan : `/login?callbackUrl=${encodeURIComponent(scan)}`;
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/**
 * The shared content travels to the browser in the URL fragment (after "#"). Browsers never send
 * the fragment to a server, so the text does not show up in request logs on the next page load.
 */
export function encodeSharedFragment(shared: { type: SharedType; content: string }): string {
  return toBase64Url(new TextEncoder().encode(JSON.stringify({ type: shared.type, content: shared.content })));
}

export function decodeSharedFragment(fragment: string, now = Date.now()): SharedPayload | null {
  const raw = fragment.replace(/^#/, "");
  if (!raw || raw.length > 40_000 || !/^[A-Za-z0-9_-]+$/.test(raw)) return null;
  try {
    const v = JSON.parse(new TextDecoder().decode(fromBase64Url(raw))) as { type?: unknown; content?: unknown };
    return parseSharedPayload(JSON.stringify({ type: v.type, content: v.content, at: now }), now);
  } catch {
    return null;
  }
}