import { accountLookupHash, normalizeAccount } from "@/lib/crypto/account";
import { db } from "@/lib/db";
import { formatVnd } from "./momo-sim";
import type { AnalyzeRequest, SpendingContext, WeightedSignal } from "./schema";

/**
 * Compares a pending transfer with the user's own history. Pure functions plus one DB loader.
 * Signals here are facts about the user's data, so their evidence is a sentence, not a quote.
 */

export const WINDOW_DAYS = 90;
/** Below this many expenses the comparison is shown, but weights are halved and confidence is capped. */
export const MIN_HISTORY = 10;

export type SpendingProfile = {
  /** Expense amounts in the window. */
  amounts: number[];
  /** Past transactions to this recipient (all time). Null when no recipient was given. */
  recipientCount: number | null;
};

function quantile(sorted: number[], q: number): number {
  const i = (sorted.length - 1) * q;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return Math.round(sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo));
}

export function spendingSignals(
  amount: number,
  profile: SpendingProfile
): { signals: WeightedSignal[]; context: SpendingContext } {
  const sorted = [...profile.amounts].sort((a, b) => a - b);
  const n = sorted.length;
  const limited = n < MIN_HISTORY;
  const median = n > 0 ? quantile(sorted, 0.5) : null;
  const p90 = n > 0 ? quantile(sorted, 0.9) : null;
  const max = n > 0 ? sorted[n - 1] : null;
  const ratio = median ? Math.round((amount / median) * 10) / 10 : null;
  const weight = (w: number) => (limited ? Math.round(w / 2) : w);
  const signals: WeightedSignal[] = [];

  if (median && max !== null && p90 !== null && ratio !== null) {
    const facts = `Số tiền ${formatVnd(amount)} gấp ${ratio} lần mức chi thường ngày của bạn (trung vị ${formatVnd(median)}, ${n} khoản chi trong ${WINDOW_DAYS} ngày qua)`;
    if (amount > max && ratio >= 5) {
      signals.push({
        code: "amount_spike",
        label: "Số tiền cao bất thường so với thói quen chi tiêu của bạn",
        weight: weight(25),
        evidence: `${facts} và cao hơn mọi khoản chi trước đó (lớn nhất ${formatVnd(max)}).`,
      });
    } else if (amount > p90 && ratio >= 3) {
      signals.push({
        code: "amount_above_usual",
        label: "Số tiền cao hơn mức bạn thường chi",
        weight: weight(10),
        evidence: `${facts}.`,
      });
    }
  }

  if (profile.recipientCount === 0 && n > 0) {
    signals.push({
      code: "new_recipient",
      label: "Người nhận chưa từng xuất hiện trong sổ giao dịch của bạn",
      weight: weight(10),
      evidence: "Không có giao dịch nào trước đây tới người nhận này.",
    });
  }

  return {
    signals,
    context: {
      historyCount: n,
      medianExpense: median,
      maxExpense: max,
      ratio,
      recipientSeen: profile.recipientCount === null ? null : profile.recipientCount > 0,
      limitedHistory: limited,
    },
  };
}

/** Sentence appended to the recommendation when the history is too short to be reliable. */
export function limitedHistoryNote(ctx: SpendingContext): string {
  return ctx.historyCount === 0
    ? "Bạn chưa có giao dịch chi nào trong sổ, nên TrustPay chưa so sánh được với thói quen chi tiêu. Hãy import sao kê để có đánh giá sát hơn."
    : `Sổ giao dịch mới có ${ctx.historyCount} khoản chi trong ${WINDOW_DAYS} ngày, nên phần so sánh với thói quen chi tiêu chỉ mang tính tham khảo.`;
}

/** Loads expenses of the last WINDOW_DAYS and counts past transactions to the recipient. Filters by userId. */
export async function loadSpendingProfile(
  userId: string,
  recipient: AnalyzeRequest["recipient"],
  now = new Date()
): Promise<SpendingProfile> {
  const since = new Date(now.getTime() - WINDOW_DAYS * 86_400_000);
  const account = recipient?.account ? normalizeAccount(recipient.account) : null;
  const hash = account ? accountLookupHash(userId, account) : null;
  const name = recipient?.name?.trim();

  const recipientWhere = hash
    ? { recipientAccountHash: hash }
    : name
      ? { recipientName: { equals: name, mode: "insensitive" as const } }
      : null;

  const [rows, recipientCount] = await Promise.all([
    db.transaction.findMany({
      where: { userId, type: "expense", date: { gte: since } },
      select: { amount: true },
      take: 2000,
    }),
    recipientWhere ? db.transaction.count({ where: { userId, ...recipientWhere } }) : Promise.resolve(null),
  ]);
  return { amounts: rows.map((r) => r.amount), recipientCount };
}