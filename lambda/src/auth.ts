import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Constant-time comparison of the shared secret. Both values are hashed first, so the
 * comparison always runs on two equal-length buffers and does not leak the secret length.
 */
export function secretsMatch(provided: string | undefined, expected: string): boolean {
  const a = createHash("sha256").update(provided ?? "").digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b) && provided !== undefined;
}
