import type { Metadata } from "next";
import { InboxWorkspace, type QuickScan } from "@/components/risk/InboxWorkspace";
import { listChannels } from "@/lib/inbox/channels";
import { listInboxEvents } from "@/lib/inbox/ingest";
import { analyzeHeuristic } from "@/lib/risk/heuristic";
import { INBOX_MESSAGES } from "@/lib/risk/inbox-sim";
import { getUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Hộp thư bảo vệ",
};

/**
 * Loads the user's real live inbox events and connected channels on the server, alongside the
 * static demo messages (quick heuristic pass only, costing zero model calls).
 */
export default async function InboxPage() {
  const userId = await getUserId().catch(() => null);
  const [initialEvents, initialChannels] = userId
    ? await Promise.all([
        listInboxEvents(userId).catch(() => []),
        listChannels(userId).catch(() => []),
      ])
    : [[], []];

  const quick: Record<string, QuickScan> = {};
  for (const m of INBOX_MESSAGES) {
    const r = analyzeHeuristic({ type: "message", content: m.content });
    quick[m.id] = { score: r.score, level: r.level, labels: r.signals.map((s) => s.label).slice(0, 3) };
  }

  return (
    <InboxWorkspace
      messages={INBOX_MESSAGES}
      quick={quick}
      initialEvents={initialEvents}
      initialChannels={initialChannels}
    />
  );
}
