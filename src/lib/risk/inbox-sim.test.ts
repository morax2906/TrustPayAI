import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzeHeuristic } from "./heuristic";
import { INBOX_MESSAGES } from "./inbox-sim";

test("simulated inbox: 10 messages, 3 safe, each gets its expected verdict", () => {
  assert.equal(INBOX_MESSAGES.length, 10);
  assert.equal(INBOX_MESSAGES.filter((m) => m.expected === "safe").length, 3);
  const wrong = INBOX_MESSAGES.filter((m) => {
    const r = analyzeHeuristic({ type: "message", content: m.content });
    return (r.level !== "safe") !== (m.expected === "scam");
  }).map((m) => m.id);
  assert.deepEqual(wrong, []);
});