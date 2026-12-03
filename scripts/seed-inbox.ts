/**
 * Puts the 10 sample messages (src/lib/risk/inbox-sim.ts) into a user's real inbox (InboxEvent).
 * Heuristic only: no model call, no network lookup, so it costs nothing and is repeatable.
 * Run: npm run seed:inbox            (demo account)
 *      npm run seed:inbox -- me@x.vn (another account)
 * Running it again updates the same rows instead of adding duplicates.
 */
import { db } from "../src/lib/db";
import { ingestInboxMessage } from "../src/lib/inbox/ingest";
import type { InboxPlatform } from "../src/lib/inbox/schema";
import { INBOX_MESSAGES } from "../src/lib/risk/inbox-sim";

const DEMO_EMAIL = "demo@trustpay.ai";

const PLATFORM: Record<string, InboxPlatform> = { sms: "sms", zalo: "zalo", messenger: "messenger" };

/** Today's date in Vietnam time at the given HH:mm. A time still ahead of now is moved to yesterday. */
function receivedAt(time: string): string {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
  const at = new Date(`${ymd}T${time}:00+07:00`);
  if (at.getTime() > Date.now()) at.setTime(at.getTime() - 86_400_000);
  return at.toISOString();
}

async function main() {
  const email = process.argv[2] ?? DEMO_EMAIL;
  const user = await db.user.findUnique({ where: { email }, select: { id: true } });
  if (!user) throw new Error(`User not found: ${email}. Run npm run db:seed first for the demo account.`);

  for (const m of INBOX_MESSAGES) {
    const r = await ingestInboxMessage(
      {
        userId: user.id,
        channelId: null,
        source: "manual_webhook",
        autoAi: false,
        input: {
          platform: PLATFORM[m.channel] ?? "other",
          sender: m.sender,
          content: m.content,
          receivedAt: receivedAt(m.time),
          refreshTimestamp: true,
        },
      },
      { network: async () => [] }
    );
    console.log(`${m.id} ${m.sender}: ${r.verdict.level} (${r.verdict.score}), expected ${m.expected}`);
  }
  console.log(`Done: ${INBOX_MESSAGES.length} messages in the inbox of ${email}.`);
}

main()
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
