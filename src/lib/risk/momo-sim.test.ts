import test from "node:test";
import assert from "node:assert/strict";
import { buildPreTransferPayload, formatVnd } from "./momo-sim";

test("buildPreTransferPayload sends amount and recipient, keeps the account out of content", () => {
  const res = buildPreTransferPayload({
    recipientName: "Nguyen Van A",
    recipientAccount: "0901 234 567",
    amount: "2.000.000",
    note: "Đặt cọc phí xử lý hoàn tiền tại m0m0.vn.xyz",
  });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.payload.type, "message");
    assert.equal(res.payload.context, "pre_transfer");
    assert.equal(res.payload.amount, 2_000_000);
    assert.deepEqual(res.payload.recipient, { name: "Nguyen Van A", account: "0901234567" });
    assert.match(res.payload.content, /Nguyen Van A/);
    assert.match(res.payload.content, /2\.000\.000/);
    assert.match(res.payload.content, /m0m0\.vn\.xyz/);
    assert.doesNotMatch(res.payload.content, /0901/);
  }
});

test("buildPreTransferPayload works without optional note or account and rejects bad input", () => {
  const noNote = buildPreTransferPayload({ recipientName: "Ban Be", recipientAccount: "", amount: "150000", note: "   " });
  assert.equal(noNote.ok, true);
  if (noNote.ok) {
    assert.equal(noNote.payload.context, "pre_transfer");
    assert.deepEqual(noNote.payload.recipient, { name: "Ban Be" });
    assert.doesNotMatch(noNote.payload.content, /Nội dung kèm theo/);
  }

  assert.equal(buildPreTransferPayload({ recipientName: "Ai Do", recipientAccount: "", amount: "0", note: "" }).ok, false);
  assert.equal(buildPreTransferPayload({ recipientName: "", recipientAccount: "", amount: "1000", note: "" }).ok, false);
  assert.equal(buildPreTransferPayload({ recipientName: "A", recipientAccount: "12ab", amount: "1000", note: "" }).ok, false);
});

test("formatVnd formats integer VND cleanly", () => {
  assert.match(formatVnd(1500000), /1\.500\.000/);
});