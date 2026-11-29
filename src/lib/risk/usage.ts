import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";

export const SCAN_DAILY_LIMIT = 30;
export const CHAT_DAILY_LIMIT = 100;

/** Calendar day in Vietnam time, as a UTC-midnight Date for the @db.Date column. */
function today(): Date {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
  return new Date(`${ymd}T00:00:00Z`);
}

async function consume(userId: string, kind: "scan" | "chat", limit: number): Promise<boolean> {
  const row = await db.apiUsage.upsert({
    where: { userId_day_kind: { userId, day: today(), kind } },
    create: { userId, day: today(), kind, count: 1 },
    update: { count: { increment: 1 } },
    select: { count: true },
  });
  return row.count <= limit;
}

/** Atomically counts one scan for the user. Returns false when the daily limit is exceeded. */
export function consumeScan(userId: string): Promise<boolean> {
  return consume(userId, "scan", SCAN_DAILY_LIMIT);
}

/** Atomically counts one chat question for the user. Returns false when the daily limit is exceeded. */
export function consumeChat(userId: string): Promise<boolean> {
  return consume(userId, "chat", CHAT_DAILY_LIMIT);
}

const DEFAULT_HAIKU_DAILY_CAP = 300;

/**
 * Global cost guard. Registration is open, so the per-user limit alone does not bound Bedrock spend.
 * Counts today's Haiku scans (Vietnam time) in ScanHistory and compares with HAIKU_DAILY_CAP.
 */
export async function haikuAllowed(): Promise<boolean> {
  const cap = getEnv().HAIKU_DAILY_CAP ?? DEFAULT_HAIKU_DAILY_CAP;
  const since = new Date(`${today().toISOString().slice(0, 10)}T00:00:00+07:00`);
  const used = await db.scanHistory.count({ where: { model: "haiku", createdAt: { gte: since } } });
  return used < cap;
}

/**
 * Global cost guard for chat. Counts every chat question today (Haiku or not) across all users,
 * so it is stricter than needed, and compares with the same HAIKU_DAILY_CAP.
 */
export async function chatHaikuAllowed(): Promise<boolean> {
  const cap = getEnv().HAIKU_DAILY_CAP ?? DEFAULT_HAIKU_DAILY_CAP;
  const agg = await db.apiUsage.aggregate({ _sum: { count: true }, where: { kind: "chat", day: today() } });
  return (agg._sum.count ?? 0) <= cap;
}
