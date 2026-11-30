import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzeHeuristic } from "./heuristic";

const codes = (r: ReturnType<typeof analyzeHeuristic>) => r.signals.map((s) => s.code);
const msg = (content: string) => analyzeHeuristic({ type: "message", content });

test("a message posing as a brand but linking elsewhere is flagged, with the host as evidence", () => {
  const r = msg("MoMo thông báo: bạn nhận được 500.000đ, xem tại https://nhan-qua.example.net/momo");
  const s = r.signals.find((x) => x.code === "brand_link_mismatch");
  assert.ok(s);
  assert.match(s.evidence, /nhan-qua\.example\.net/);
  assert.notEqual(r.level, "safe");
});

test("the claim can be a bracketed prefix or 'thong bao tu <brand>'", () => {
  assert.ok(codes(msg("[Vietcombank] Quý khách vui lòng cập nhật tại https://cap-nhat.example.net")).includes("brand_link_mismatch"));
  assert.ok(codes(msg("Thông báo từ Shopee: đơn hàng bị hoãn, xem https://don-hang.example.net")).includes("brand_link_mismatch"));
});

test("official links, passing mentions, look-alike domains and URL scans do not trigger it", () => {
  assert.ok(!codes(msg("MoMo thông báo: số dư thay đổi, xem tại https://momo.vn/lich-su")).includes("brand_link_mismatch"));
  assert.ok(!codes(msg("Chuyển momo cho mình nhé, bài hát hay nè https://youtube.com/watch?v=abc")).includes("brand_link_mismatch"));
  const lookalike = msg("Vietcombank thông báo: xác thực tại http://vietcombank-xacthuc.top");
  assert.ok(codes(lookalike).includes("brand_impersonation"));
  assert.ok(!codes(lookalike).includes("brand_link_mismatch"));
  assert.ok(!codes(analyzeHeuristic({ type: "url", content: "https://example.net/momo" })).includes("brand_link_mismatch"));
});

test("a message that claims a brand but has no link is not flagged", () => {
  assert.ok(!codes(msg("MoMo thông báo: bạn vừa nhận 50.000đ từ Lan")).includes("brand_link_mismatch"));
});
