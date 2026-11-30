/** Pure helper, safe for client bundles (no node:crypto). */
export function normalizeAccount(raw: string): string | null {
  const digits = raw.replace(/[\s.\-]/g, "");
  return /^\d{6,20}$/.test(digits) ? digits : null;
}