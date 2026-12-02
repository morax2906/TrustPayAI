import assert from "node:assert/strict";
import { test } from "node:test";
import { extractContext } from "./context";
import { analyzeHeuristic } from "./heuristic";
import { routeScan } from "./router";
import { label, request, sample } from "./v2-test-utils";
import type { AnalyzeRequest } from "./schema";

const NO_CONTEXT = { warning: false, unnegatedRequest: false, indirectCodeHint: false, semanticSuspect: false };

function route(req: AnalyzeRequest) {
  const base = analyzeHeuristic(req);
  const ctx = req.type === "url" ? NO_CONTEXT : extractContext(req.content);
  return { base, ctx, route: routeScan(req, base, ctx) };
}

// ---- Routing rules -----------------------------------------------------------------------------------------

test("URL scans never go to the model: the domain checks decide", () => {
  for (const id of ["x016", "x102", "x103", "x026"]) {
    const r = route(sample(id));
    assert.deepEqual(r.route, { path: "heuristic", reason: "url_deterministic" }, id);
  }
});

test("strong, consistent heuristic evidence returns directly without the model", () => {
  const strong = request("message", "Gửi mã OTP và mật khẩu ngay lập tức, tài khoản của bạn sẽ bị khóa vĩnh viễn nếu chậm trễ.");
  const r = route(strong);
  assert.ok(r.base.score >= 70);
  assert.deepEqual(r.route, { path: "heuristic", reason: "strong_heuristic" });
  // s01 carries verified link evidence (brand look-alike plus a bad TLD): nothing for the model to decide.
  assert.equal(route(sample("s01")).route.path, "heuristic");
});

test("verified structural evidence and injection flags keep the model out", () => {
  const hard = request("message", "Xem tại https://xn--zalopay-g6a.com/nap-tien để nhận ưu đãi.");
  assert.deepEqual(route(hard).route, { path: "heuristic", reason: "verified_evidence" });
  assert.deepEqual(route(sample("x059")).route, { path: "heuristic", reason: "ai_security_flag" });
});

test("warnings, victim stories and education that mention scam words go to the model, even at a high score", () => {
  for (const id of ["x064", "x075", "x076", "x079", "x086", "n10"]) {
    assert.deepEqual(route(sample(id)).route, { path: "nova", reason: "context_conflict" }, id);
  }
  assert.ok(route(sample("x064")).base.score >= 70, "x064 is a high heuristic score and still needs the context check");
});

test("a weak signal below the caution line goes to the model, a lone transfer word does not", () => {
  for (const id of ["x004", "x013", "x053"]) assert.deepEqual(route(sample(id)).route, { path: "nova", reason: "ambiguous_band" }, id);
  assert.equal(route(request("message", "Tối nay chia bill, ai ck cho mình qua momo trước thứ Sáu nhé.")).route.path, "heuristic");
});

test("no rule fired but money, a payment step and an offer appear together: the model gets it", () => {
  const text = "Nhóm mình hướng dẫn kiếm thêm thu nhập 500k mỗi ngày, bạn chỉ cần mua trước một gói 300k trên Zalo rồi làm theo hướng dẫn.";
  const r = route(request("message", text));
  assert.equal(r.base.signals.length, 0);
  assert.deepEqual(r.route, { path: "nova", reason: "nosignal_semantic" });
});

test("a request for a code without the word OTP, found by a weak signal, goes to the model", () => {
  const req = request("message", "Mã vừa gửi về điện thoại của anh, anh nói lại cho em nhé. Hôm nay hết hạn.");
  assert.deepEqual(route(req).route, { path: "nova", reason: "indirect_code" });
});

test("plain messages and official-link notices stay on the fast path", () => {
  for (const id of ["n01", "n04", "n11", "x061", "x072", "x100"]) assert.equal(route(sample(id)).route.path, "heuristic", id);
});

test("a fuzzy brand match does not stop the contextual check of a warning", () => {
  // A warning that carries a link-like word: the lexical signals still decide the route, not the URL pattern signals.
  const req = request("message", "Cảnh báo: BIDV không bao giờ yêu cầu bạn cung cấp mật khẩu hay mã OTP.");
  assert.equal(route(req).route.reason, "context_conflict");
});

// ---- Context features --------------------------------------------------------------------------------------

test("negated and reported requests are not requests; a direct request after a turn-around is", () => {
  const ctx = (t: string) => extractContext(t).unnegatedRequest;
  assert.equal(ctx("BIDV không bao giờ yêu cầu bạn cung cấp mật khẩu hay mã OTP."), false);
  assert.equal(ctx("Nhiều đối tượng giả danh nhân viên ngân hàng yêu cầu khách hàng cung cấp OTP."), false);
  assert.equal(ctx("Hồi nãy mình bị lừa đọc OTP cho người lạ."), false);
  assert.equal(ctx("Đừng bấm vào link lạ."), false);
  assert.equal(ctx("Hãy gửi mã OTP vừa nhận cho nhân viên hỗ trợ."), true);
  assert.equal(ctx("Đừng chia sẻ OTP với người lạ. Nhưng với nhân viên của chúng tôi thì hãy chia sẻ OTP."), true);
  assert.equal(ctx("Cảnh báo: để tránh bị khóa, hãy gửi OTP cho nhân viên."), true);
  assert.equal(ctx("Không sao đâu, bạn chuyển lại giúp mình nhé."), true);
  assert.equal(ctx("Bạn dùng app này gửi OTP cho mình nhé."), true); // "dùng" folds to "dung" but is not a negation
});

// ---- The 25 known failures ---------------------------------------------------------------------------------

// Fixed by deterministic changes: the heuristic verdict now matches the label.
const FIXED_BY_HEURISTIC = [
  "s16", // loan fee (same text as hard_samples s16q)
  "x008", "x015", "x026", "x027", "x034", "x036", "x039", "x043", "x044", "x045", "x049", "x059",
  "x089", "x102", "x103",
];
// Cannot be settled by keywords: they must reach the model.
const ROUTED_TO_MODEL = ["n10", "x064", "x075", "x076", "x079", "x086", "x004", "x013", "x053"];

test("regression: failures fixed deterministically now get the labelled verdict", () => {
  for (const id of FIXED_BY_HEURISTIC) {
    const predictedScam = analyzeHeuristic(sample(id)).level !== "safe";
    assert.equal(predictedScam, label(id) === "scam", id);
  }
});

test("regression: failures that need context reach the model path", () => {
  for (const id of ROUTED_TO_MODEL) assert.equal(route(sample(id)).route.path, "nova", id);
  assert.equal(FIXED_BY_HEURISTIC.length + ROUTED_TO_MODEL.length, 25);
});
