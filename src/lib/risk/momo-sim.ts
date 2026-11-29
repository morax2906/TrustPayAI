import { normalizeAccount } from "@/lib/account-number";
import type { AnalyzeRequest } from "./schema";

export type PreTransferFormRaw = {
  recipientName: string;
  recipientAccount: string;
  amount: string;
  note: string;
};

export type PreTransferResult =
  | { ok: true; payload: AnalyzeRequest; amountNum: number }
  | { ok: false; error: string };

export const MOMO_SCENARIOS: Array<{
  id: string;
  label: string;
  tone: "scam" | "safe";
  data: PreTransferFormRaw;
}> = [
  {
    id: "momo-scam",
    label: "Kịch bản nghi lừa đảo",
    tone: "scam",
    data: {
      recipientName: "Bộ phận hỗ trợ hoàn tiền",
      recipientAccount: "0988777666",
      amount: "2500000",
      note: "Chuyển tiền đặt cọc phí xử lý gấp trong 30 phút để nhận hoàn tiền tại https://m0m0.vn.xyz/hoan-tien",
    },
  },
  {
    id: "momo-safe",
    label: "Kịch bản chuyển bạn bè",
    tone: "safe",
    data: {
      recipientName: "Trần Minh Khôi",
      recipientAccount: "0912345678",
      amount: "120000",
      note: "Tiền ăn trưa hôm nay",
    },
  },
];

export function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(amount)} đ`;
}

export function buildPreTransferPayload(raw: PreTransferFormRaw): PreTransferResult {
  const recipientName = raw.recipientName.trim();
  if (!recipientName) {
    return { ok: false, error: "Vui lòng nhập tên người nhận." };
  }

  const rawAccount = raw.recipientAccount.trim();
  const account = rawAccount ? normalizeAccount(rawAccount) : null;
  if (rawAccount && !account) {
    return { ok: false, error: "Số tài khoản / SĐT cần từ 6 đến 20 chữ số." };
  }

  const normalizedDigits = raw.amount.replace(/[.,\s_]/g, "");
  const amountNum = Number(normalizedDigits);
  if (!Number.isFinite(amountNum) || !Number.isInteger(amountNum) || amountNum <= 0 || amountNum > 2_000_000_000) {
    return { ok: false, error: "Vui lòng nhập số tiền hợp lệ (lớn hơn 0 VND)." };
  }

  const note = raw.note.trim();
  // The account number stays out of `content`, so it is not sent to the LLM or kept in history.
  const lines = [`Chuyển ${formatVnd(amountNum)} đến ${recipientName}.`];
  if (note) {
    lines.push(`Nội dung kèm theo: ${note}`);
  }

  return {
    ok: true,
    amountNum,
    payload: {
      type: "message",
      content: lines.join("\n").slice(0, 5000),
      context: "pre_transfer",
      amount: amountNum,
      recipient: { name: recipientName.slice(0, 100), ...(account ? { account } : {}) },
    },
  };
}