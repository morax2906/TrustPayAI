import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";

/**
 * Protection for recipient account numbers.
 * - The master key is ACCOUNT_ENCRYPTION_KEY (32 random bytes, base64). It never leaves the server.
 * - Each user gets their own keys, derived with HKDF from the master key and the user id
 *   (the id never changes, unlike email or phone, so stored data stays readable).
 * - `enc` is AES-256-GCM with a random IV, so the same number encrypts differently every time.
 * - `hash` is a keyed HMAC, used only to answer "has this user paid this account before?".
 * - `last4` is kept in clear for display.
 */

const VERSION = "v1";

export function normalizeAccount(raw: string): string | null {
  const digits = raw.replace(/[\s.\-]/g, "");
  return /^\d{6,20}$/.test(digits) ? digits : null;
}

function masterKey(): Buffer | null {
  const raw = process.env.ACCOUNT_ENCRYPTION_KEY;
  if (!raw) return null;
  const key = Buffer.from(raw, "base64");
  return key.length === 32 ? key : null;
}

export function isAccountCryptoConfigured(): boolean {
  return masterKey() !== null;
}

function derive(master: Buffer, userId: string, purpose: "enc" | "hash"): Buffer {
  return Buffer.from(hkdfSync("sha256", master, Buffer.from(userId), Buffer.from(`trustpay:account:${purpose}:${VERSION}`), 32));
}

export type ProtectedAccount = {
  enc: string | null;
  hash: string | null;
  last4: string;
};

/** Hash used for lookups. Null when no key is configured. */
export function accountLookupHash(userId: string, account: string, key: Buffer | null = masterKey()): string | null {
  if (!key) return null;
  return createHmac("sha256", derive(key, userId, "hash")).update(account).digest("hex");
}

/** Encrypts `account` (already normalized). Without a key, only the last 4 digits are kept. */
export function protectAccount(userId: string, account: string, key: Buffer | null = masterKey()): ProtectedAccount {
  const last4 = account.slice(-4);
  if (!key) return { enc: null, hash: null, last4 };
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", derive(key, userId, "enc"), iv);
  cipher.setAAD(Buffer.from(userId));
  const ct = Buffer.concat([cipher.update(account, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  const enc = [VERSION, iv.toString("base64"), ct.toString("base64"), tag.toString("base64")].join(".");
  return { enc, hash: accountLookupHash(userId, account, key), last4 };
}

/** Decrypts a value from `protectAccount`. Returns null on a wrong key, wrong user or tampering. */
export function revealAccount(userId: string, enc: string, key: Buffer | null = masterKey()): string | null {
  if (!key) return null;
  const [version, iv, ct, tag] = enc.split(".");
  if (version !== VERSION || !iv || !ct || !tag) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", derive(key, userId, "enc"), Buffer.from(iv, "base64"));
    decipher.setAAD(Buffer.from(userId));
    decipher.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(ct, "base64")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}