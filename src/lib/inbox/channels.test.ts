import assert from "node:assert/strict";
import { test } from "node:test";
import { generateChannelToken, hashChannelToken, parseBearerToken, TOKEN_PREFIX } from "./channels";
import { makeInboxExcerpt, sanitizeSender } from "./schema";

test("generateChannelToken produces tp_live_ token, SHA-256 hash, and lastFour", () => {
  const tok = generateChannelToken();
  assert.ok(tok.plain.startsWith(TOKEN_PREFIX));
  assert.equal(tok.plain.length, TOKEN_PREFIX.length + 48);
  assert.equal(tok.lastFour, tok.plain.slice(-4));
  assert.equal(tok.tokenHash, hashChannelToken(tok.plain));
  assert.equal(tok.tokenHash.length, 64);
});

test("parseBearerToken extracts valid tp_live_ tokens and rejects invalid headers", () => {
  const tok = generateChannelToken();
  assert.equal(parseBearerToken(`Bearer ${tok.plain}`), tok.plain);
  assert.equal(parseBearerToken(`bearer   ${tok.plain}  `), tok.plain);
  assert.equal(parseBearerToken(null), null);
  assert.equal(parseBearerToken("Basic abc123"), null);
  assert.equal(parseBearerToken("Bearer short"), null);
  assert.equal(parseBearerToken("Bearer wrongprefix_1234567890abcdef1234"), null);
});

test("makeInboxExcerpt masks OTPs, bank accounts, and phone numbers", () => {
  const raw = "Ma OTP cua ban la 482913. Chuyen vao STK 1903 4567 8912 34 gap!";
  const excerpt = makeInboxExcerpt(raw);
  assert.ok(!excerpt.includes("482913"));
  assert.ok(!excerpt.includes("1903"));
  assert.ok(!excerpt.includes("8912"));
  assert.ok(excerpt.includes("••••••"));
});

test("sanitizeSender masks long phone/account runs while keeping last 4 digits", () => {
  assert.equal(sanitizeSender("  0987 654 321  "), "••••4321");
  assert.equal(sanitizeSender("VCB-Notice"), "VCB-Notice");
});
