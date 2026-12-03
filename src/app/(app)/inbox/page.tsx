import type { Metadata } from "next";
import { InboxWorkspace } from "@/components/risk/InboxWorkspace";
import { listChannels } from "@/lib/inbox/channels";
import { listInboxEvents } from "@/lib/inbox/ingest";
import { getUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Hộp thư bảo vệ",
};

/** Loads the user's inbox events and connected channels on the server. */
export default async function InboxPage() {
  const userId = await getUserId().catch(() => null);
  const [initialEvents, initialChannels] = userId
    ? await Promise.all([
        listInboxEvents(userId).catch(() => []),
        listChannels(userId).catch(() => []),
      ])
    : [[], []];

  return <InboxWorkspace initialEvents={initialEvents} initialChannels={initialChannels} />;
}
