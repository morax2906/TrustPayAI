import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { accountLookupHash, normalizeAccount, protectAccount, revealAccount } from "./account";

const key = randomBytes(32);

test("normalizeAccount keeps 6-20 digits and strips separators", () => {
  assert.equal(normalizeAccount("0123 456.789-0"), "01234567890");
  assert.equal(normalizeAccount("12345"), null);
  assert.equal(normalizeAccount("abc123456"), null);
});

test("protectAccount round-trips per user and hides the number", () => {
  const p = protectAccount("user-a", "0123456789", key);
  assert.equal(p.last4, "6789");
  assert.ok(p.enc && !p.enc.includes("0123456789"));
  assert.equal(revealAccount("user-a", p.enc ?? "", key), "0123456789");
  // Another user's key cannot read it.
  assert.equal(revealAccount("user-b", p.enc ?? "", key), null);
  // Random IV: same input encrypts differently.
  assert.notEqual(protectAccount("user-a", "0123456789", key).enc, p.enc);
});

test("lookup hash is stable per user and differs across users", () => {
  assert.equal(accountLookupHash("user-a", "0123456789", key), protectAccount("user-a", "0123456789", key).hash);
  assert.notEqual(accountLookupHash("user-a", "0123456789", key), accountLookupHash("user-b", "0123456789", key));
});

test("without a key only last4 is kept", () => {
  assert.deepEqual(protectAccount("user-a", "0123456789", null), { enc: null, hash: null, last4: "6789" });
});