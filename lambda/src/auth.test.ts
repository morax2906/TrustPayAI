import assert from "node:assert/strict";
import { test } from "node:test";
import { secretsMatch } from "./auth";

const expected = "a".repeat(40);

test("secretsMatch accepts the exact secret", () => {
  assert.equal(secretsMatch(expected, expected), true);
});

test("secretsMatch rejects a missing, empty, shorter, longer or different secret", () => {
  assert.equal(secretsMatch(undefined, expected), false);
  assert.equal(secretsMatch("", expected), false);
  assert.equal(secretsMatch(expected.slice(1), expected), false);
  assert.equal(secretsMatch(`${expected}x`, expected), false);
  assert.equal(secretsMatch("b".repeat(40), expected), false);
});
