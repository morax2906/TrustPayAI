import test from "node:test";
import assert from "node:assert/strict";
import { resolvePageInput } from "./pagination";

test("resolves a page number only when it is a whole page in range", () => {
  assert.equal(resolvePageInput("4", 8), 4);
  assert.equal(resolvePageInput("1", 8), 1);
  assert.equal(resolvePageInput("8", 8), 8);
});

test("rejects blank, fractional, nonnumeric, and out-of-range page input", () => {
  assert.equal(resolvePageInput("", 8), null);
  assert.equal(resolvePageInput("2.5", 8), null);
  assert.equal(resolvePageInput("page", 8), null);
  assert.equal(resolvePageInput("0", 8), null);
  assert.equal(resolvePageInput("9", 8), null);
});

test("keeps page one valid when there is only one page", () => {
  assert.equal(resolvePageInput("1", 1), 1);
  assert.equal(resolvePageInput("2", 1), null);
});
