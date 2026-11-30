import test from "node:test";
import assert from "node:assert/strict";
import { getCategoryColor } from "./category-colors";

test("expense category colors follow stable category slugs", () => {
  assert.equal(getCategoryColor("food"), "#0B7A75");
  assert.equal(getCategoryColor("transport"), "#152946");
  assert.equal(getCategoryColor("shopping"), "#D97706");
  assert.equal(getCategoryColor("bills"), "#AE2070");
  assert.equal(getCategoryColor("entertainment"), "#2563EB");
  assert.equal(getCategoryColor("health"), "#059669");
  assert.equal(getCategoryColor("education"), "#7C3AED");
  assert.equal(getCategoryColor("transfer"), "#DC2626");
  assert.equal(getCategoryColor("other"), "#64748B");
});

test("income stays green and uncategorized transactions stay neutral", () => {
  assert.equal(getCategoryColor("income"), "#15803D");
  assert.equal(getCategoryColor("uncategorized"), "#475569");
  assert.equal(getCategoryColor(null), "#475569");
});

test("unknown category slugs use a neutral fallback", () => {
  assert.equal(getCategoryColor("new-category"), "#475569");
});
