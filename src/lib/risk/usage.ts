import type { UsageKind } from "@prisma/client";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";

export const SCAN_DAILY_LIMIT = 30;
export const CHAT_DAILY_LIMIT = 100;
/** Max model categorization batches per user per day. */
export const CATEGORIZE_DAILY_BATCHES = 10;

/** Calendar day in Vietnam time, as a UTC-midnight Date for the @db.Date column. */
function today(): Date {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
  return new Date(`${ymd}T00:00:00Z`);
}

/** Atomically counts `amount` units for the user. Returns false when the daily limit is exceeded. */
export async function consumeUsage(
  userId: string,
  kind: UsageKind,
  limit: number,
  amount = 1
): Promise<boolean> {
  const row = await db.apiUsage.upsert({
    where: { userId_day_kind: { userId, day: today(), kind } },
    create: { userId, day: today(), kind, count: amount },
    update: { count: { increment: amount } },
    select: { count: true },
  });
  return row.count <= limit;
}

/** Counts one scan for the user. Returns false when the daily limit is exceeded. */
export function consumeScan(userId: string): Promise<boolean> {
  return consumeUsage(userId, "scan", SCAN_DAILY_LIMIT);
}

/** Counts one chat question for the user. Returns false when the daily limit is exceeded. */
export function consumeChat(userId: string): Promise<boolean> {
  return consumeUsage(userId, "chat", CHAT_DAILY_LIMIT);
}

const DEFAULT_AI_DAILY_CAP = 300;

/** Daily cap of model calls across all users. AI_DAILY_CAP, or the old HAIKU_DAILY_CAP name, or the default. */
export function dailyAiCap(env: { AI_DAILY_CAP?: number; HAIKU_DAILY_CAP?: number } = getEnv()): number {
  return env.AI_DAILY_CAP ?? env.HAIKU_DAILY_CAP ?? DEFAULT_AI_DAILY_CAP;
}

/**
 * Global cost guard. Registration is open, so the per-user limit alone does not bound model spend.
 * Counts today's model scans (Vietnam time) plus categorization batches, and compares with the daily cap.
 */
export async function llmAllowed(): Promise<boolean> {
  const cap = dailyAiCap();
  const day = today();
  const since = new Date(`${day.toISOString().slice(0, 10)}T00:00:00+07:00`);
  const [scans, batches] = await Promise.all([
    db.scanHistory.count({ where: { model: "nova", createdAt: { gte: since } } }),
    db.apiUsage.aggregate({ where: { day, kind: "categorize" }, _sum: { count: true } }),
  ]);
  return scans + (batches._sum.count ?? 0) < cap;
}

/**
 * Global cost guard for chat. Counts every chat question today (model or not) across all users,
 * so it is stricter than needed, and compares with the same daily cap.
 */
export async function chatLlmAllowed(): Promise<boolean> {
  const cap = dailyAiCap();
  const agg = await db.apiUsage.aggregate({ _sum: { count: true }, where: { kind: "chat", day: today() } });
  return (agg._sum.count ?? 0) <= cap;
}
