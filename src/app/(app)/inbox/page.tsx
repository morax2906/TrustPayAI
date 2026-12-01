import type { Metadata } from "next";
import { InboxWorkspace, type QuickScan } from "@/components/risk/InboxWorkspace";
import { analyzeHeuristic } from "@/lib/risk/heuristic";
import { INBOX_MESSAGES } from "@/lib/risk/inbox-sim";

export const metadata: Metadata = {
  title: "Hộp thư mô phỏng",
};

/**
 * The quick pass over every message uses only the local heuristic, on the server, so opening the
 * page costs no model calls and no daily scans. A detailed scan runs only when the user asks for one.
 */
export default function InboxPage() {
  const quick: Record<string, QuickScan> = {};
  for (const m of INBOX_MESSAGES) {
    const r = analyzeHeuristic({ type: "message", content: m.content });
    quick[m.id] = { score: r.score, level: r.level, labels: r.signals.map((s) => s.label).slice(0, 3) };
  }
  return <InboxWorkspace messages={INBOX_MESSAGES} quick={quick} />;
}