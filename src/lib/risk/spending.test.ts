import assert from "node:assert/strict";
import { test } from "node:test";
import { withSpending } from "./pipeline";
import { analyzeHeuristic } from "./heuristic";
import { MIN_HISTORY, spendingSignals } from "./spending";

// 30 everyday expenses around 50k-200k.
const usual = Array.from({ length: 30 }, (_, i) => 50_000 + (i % 6) * 30_000);
const codes = (r: { signals: { code: string }[] }) => r.signals.map((s) => s.code);

test("large amount to a new recipient raises caution even with a clean message", () => {
  const { signals, context } = spendingSignals(2_500_000, { amounts: usual, recipientCount: 0 });
  assert.deepEqual(signals.map((s) => s.code), ["amount_spike", "new_recipient"]);
  assert.equal(context.recipientSeen, false);
  assert.equal(context.limitedHistory, false);
  const r = analyzeHeuristic({ type: "message", content: "Chuyển tiền cho bạn", context: "pre_transfer" }, signals);
  assert.equal(r.level, "caution");
  assert.match(signals[0].evidence, /gấp \d+(\.\d)? lần/);
});

test("usual amount to a known recipient adds nothing", () => {
  const { signals, context } = spendingSignals(120_000, { amounts: usual, recipientCount: 3 });
  assert.deepEqual(signals, []);
  assert.equal(context.recipientSeen, true);
});

test("moderately high amount gives the weaker signal", () => {
  const { signals } = spendingSignals(600_000, { amounts: usual, recipientCount: null });
  assert.deepEqual(signals.map((s) => s.code), ["amount_above_usual"]);
});

test("short history halves weights, caps confidence and explains why", () => {
  const few = usual.slice(0, MIN_HISTORY - 1);
  const full = spendingSignals(2_500_000, { amounts: usual, recipientCount: 0 });
  const short = spendingSignals(2_500_000, { amounts: few, recipientCount: 0 });
  assert.equal(short.context.limitedHistory, true);
  assert.ok(short.signals[0].weight < full.signals[0].weight);

  const base = analyzeHeuristic({ type: "message", content: "Gửi mã OTP cho tôi", context: "pre_transfer" }, short.signals);
  const r = withSpending(base, short.context);
  assert.ok(r.confidence <= 0.6);
  assert.match(r.recommendation, /chỉ mang tính tham khảo/);
  assert.ok(codes(r).includes("amount_spike"));
});

test("no history: no amount signals, still advice", () => {
  const { signals, context } = spendingSignals(2_500_000, { amounts: [], recipientCount: 0 });
  assert.deepEqual(signals, []);
  const r = withSpending(analyzeHeuristic({ type: "message", content: "Chuyển tiền", context: "pre_transfer" }), context);
  assert.match(r.recommendation, /chưa có giao dịch chi nào/);
});