import assert from "node:assert/strict";
import { test } from "node:test";
import {
  SHARED_TTL_MS,
  buildSharedContent,
  decodeSharedFragment,
  encodeSharedFragment,
  parseSharedPayload,
  shareRedirectTarget,
} from "./shared-content";

test("SMS share keeps the text as a message", () => {
  assert.deepEqual(buildSharedContent({ text: "Gửi mã OTP cho tôi" }), { type: "message", content: "Gửi mã OTP cho tôi" });
});

test("browser share with only a URL becomes a url scan, title dropped", () => {
  assert.deepEqual(buildSharedContent({ title: "Đăng nhập", url: "https://m0m0.vn.xyz/login" }), {
    type: "url",
    content: "https://m0m0.vn.xyz/login",
  });
});
test("text plus a separate url are joined, duplicate url not repeated", () => {
  assert.equal(buildSharedContent({ text: "Xem nè", url: "https://a.top" })?.content, "Xem nè\nhttps://a.top");
  assert.equal(buildSharedContent({ text: "Xem https://a.top", url: "https://a.top" })?.content, "Xem https://a.top");
});

test("empty share and oversize share", () => {
  assert.equal(buildSharedContent({ title: " ", text: "", url: null }), null);
  assert.equal(buildSharedContent({ text: "a".repeat(6000) })?.content.length, 5000);
});
test("stored payload is validated and expires", () => {
  const now = 1_000_000_000;
  const ok = JSON.stringify({ type: "message", content: "x", at: now });
  assert.deepEqual(parseSharedPayload(ok, now), { type: "message", content: "x", at: now });
  assert.equal(parseSharedPayload(ok, now + SHARED_TTL_MS + 1), null);
  assert.equal(parseSharedPayload(JSON.stringify({ type: "other", content: "x", at: now }), now), null);
  assert.equal(parseSharedPayload("not json", now), null);
  assert.equal(parseSharedPayload(null, now), null);
});

test("signed-out users go through login and come back to the scanner", () => {
  assert.equal(shareRedirectTarget(true), "/scan?from=share");
  assert.equal(shareRedirectTarget(false), "/login?callbackUrl=%2Fscan%3Ffrom%3Dshare");
});
test("fragment round-trips Vietnamese text and rejects junk", () => {
  const shared = { type: "message" as const, content: "Tài khoản sẽ bị khóa, gửi OTP ngay" };
  const frag = encodeSharedFragment(shared);
  assert.match(frag, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(decodeSharedFragment(`#${frag}`, 5), { ...shared, at: 5 });
  assert.equal(decodeSharedFragment("#not base64 !"), null);
  assert.equal(decodeSharedFragment(""), null);
  assert.equal(decodeSharedFragment(encodeSharedFragment({ type: "message", content: "  " })), null);
});