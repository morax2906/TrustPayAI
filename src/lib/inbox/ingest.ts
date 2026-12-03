import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { analyze } from "@/lib/risk/analyze";
import { analyzeHeuristic } from "@/lib/risk/heuristic";
import { saveScan } from "@/lib/risk/history";
import { networkSignals } from "@/lib/risk/network";
import { levelFromScore, type AnalyzeRequest, type AnalyzeResponse, type Level, type WeightedSignal } from "@/lib/risk/schema";
import { consumeScan, llmAllowed } from "@/lib/risk/usage";
import {
  makeInboxExcerpt,
  sanitizeSender,
  type AiSummaryDto,
  type ChannelSourceValue,
  type InboxEventDto,
  type IngestRequestInput,
  type QuickSignalDto,
} from "./schema";

export const AUTO_AI_MIN_SCORE = 30;
export const ALERT_MIN_SCORE = 35;

export type IngestResult = {
  event: InboxEventDto;
  shouldAlert: boolean;
  verdict: {
    score: number;
    level: Level;
    recommendation: string;
    model: "nova" | "heuristic";
    signals: QuickSignalDto[];
  };
};

export type IngestParams = {
  userId: string;
  channelId: string | null;
  source: ChannelSourceValue;
  autoAi: boolean;
  input: IngestRequestInput;
};

export type IngestDeps = {
  network?: (req: AnalyzeRequest) => Promise<WeightedSignal[]>;
  heuristic?: (req: AnalyzeRequest, extra?: WeightedSignal[]) => AnalyzeResponse;
  consumeScan?: (userId: string) => Promise<boolean>;
  llmAllowed?: () => Promise<boolean>;
  analyzeWithAi?: (req: AnalyzeRequest, extraSignals: WeightedSignal[]) => Promise<AnalyzeResponse>;
  saveScan?: (userId: string, req: AnalyzeRequest, res: AnalyzeResponse) => Promise<string>;
  upsertEvent?: (args: {
    userId: string;
    channelId: string | null;
    source: ChannelSourceValue;
    platform: string;
    senderLabel: string;
    excerpt: string;
    contentHash: string;
    quickScore: number;
    quickLevel: Level;
    quickSignals: QuickSignalDto[];
    aiSummary: AiSummaryDto | null;
    scanId: string | null;
    receivedAt: Date;
    refreshTimestamp?: boolean;
  }) => Promise<InboxEventDto>;
};

/**
 * Strips raw evidence quotes from an `AnalyzeResponse` before saving to Postgres,
 * keeping only signal codes/labels and the non-verbatim AI recommendation.
 */
export function buildSanitizedAiSummary(res: AnalyzeResponse): AiSummaryDto {
  return {
    score: res.score,
    level: res.level,
    model: res.model,
    confidence: res.confidence,
    recommendation: res.recommendation,
    signals: res.signals.map(({ code, label }) => ({ code, label })),
    ...(res.scanId ? { scanId: res.scanId } : {}),
  };
}

function parseSignalsJson(raw: Prisma.JsonValue): QuickSignalDto[] {
  if (!Array.isArray(raw)) return [];
  const out: QuickSignalDto[] = [];
  for (const item of raw) {
    if (typeof item === "object" && item !== null) {
      const code = (item as { code?: unknown }).code;
      const label = (item as { label?: unknown }).label;
      if (typeof code === "string" && typeof label === "string") {
        out.push({ code, label });
      }
    }
  }
  return out;
}

function parseAiSummaryJson(raw: Prisma.JsonValue | null): AiSummaryDto | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.score !== "number" ||
    (obj.level !== "safe" && obj.level !== "caution" && obj.level !== "high") ||
    (obj.model !== "nova" && obj.model !== "heuristic") ||
    typeof obj.confidence !== "number" ||
    typeof obj.recommendation !== "string"
  ) {
    return null;
  }
  return {
    score: obj.score,
    level: obj.level,
    model: obj.model,
    confidence: obj.confidence,
    recommendation: obj.recommendation,
    signals: parseSignalsJson((obj.signals ?? []) as Prisma.JsonValue),
    ...(typeof obj.scanId === "string" ? { scanId: obj.scanId } : {}),
  };
}

function rowToDto(row: {
  id: string;
  source: ChannelSourceValue;
  platform: string;
  senderLabel: string;
  excerpt: string;
  quickScore: number;
  quickLevel: string;
  quickSignals: Prisma.JsonValue;
  aiSummary: Prisma.JsonValue | null;
  scanId: string | null;
  receivedAt: Date;
  readAt: Date | null;
}): InboxEventDto {
  const level: Level =
    row.quickLevel === "high" || row.quickLevel === "caution" || row.quickLevel === "safe"
      ? row.quickLevel
      : levelFromScore(row.quickScore);
  return {
    id: row.id,
    source: row.source,
    platform: row.platform,
    senderLabel: row.senderLabel,
    excerpt: row.excerpt,
    quickScore: row.quickScore,
    quickLevel: level,
    quickSignals: parseSignalsJson(row.quickSignals),
    aiSummary: parseAiSummaryJson(row.aiSummary),
    scanId: row.scanId,
    receivedAt: row.receivedAt.toISOString(),
    readAt: row.readAt ? row.readAt.toISOString() : null,
  };
}

async function defaultUpsertEvent(args: {
  userId: string;
  channelId: string | null;
  source: ChannelSourceValue;
  platform: string;
  senderLabel: string;
  excerpt: string;
  contentHash: string;
  quickScore: number;
  quickLevel: Level;
  quickSignals: QuickSignalDto[];
  aiSummary: AiSummaryDto | null;
  scanId: string | null;
  receivedAt: Date;
  refreshTimestamp?: boolean;
}): Promise<InboxEventDto> {
  const row = await db.inboxEvent.upsert({
    where: {
      userId_contentHash_senderLabel: {
        userId: args.userId,
        contentHash: args.contentHash,
        senderLabel: args.senderLabel,
      },
    },
    create: {
      userId: args.userId,
      channelId: args.channelId,
      source: args.source,
      platform: args.platform,
      senderLabel: args.senderLabel,
      excerpt: args.excerpt,
      contentHash: args.contentHash,
      quickScore: args.quickScore,
      quickLevel: args.quickLevel,
      quickSignals: args.quickSignals as unknown as Prisma.InputJsonValue,
      aiSummary: args.aiSummary ? (args.aiSummary as unknown as Prisma.InputJsonValue) : undefined,
      scanId: args.scanId,
      receivedAt: args.receivedAt,
    },
    update: {
      quickScore: args.quickScore,
      quickLevel: args.quickLevel,
      quickSignals: args.quickSignals as unknown as Prisma.InputJsonValue,
      ...(args.refreshTimestamp ? { receivedAt: args.receivedAt, readAt: null } : {}),
      ...(args.aiSummary ? { aiSummary: args.aiSummary as unknown as Prisma.InputJsonValue } : {}),
      ...(args.scanId ? { scanId: args.scanId } : {}),
    },
  });
  return rowToDto(row);
}

/**
 * Ingests a real incoming message from a connected channel (or user session).
 * Runs deterministic + network detectors first; optionally runs Bedrock AI in RAM
 * when enabled and suspicious, then stores only the masked excerpt, hash, and signals.
 */
export async function ingestInboxMessage(params: IngestParams, deps: IngestDeps = {}): Promise<IngestResult> {
  const req: AnalyzeRequest = { type: "message", content: params.input.content };
  const getNetwork = deps.network ?? ((r) => networkSignals(r).catch((): WeightedSignal[] => []));
  const runHeuristic = deps.heuristic ?? analyzeHeuristic;
  const checkScanQuota = deps.consumeScan ?? consumeScan;
  const checkLlmAllowed = deps.llmAllowed ?? (() => llmAllowed().catch(() => false));
  const runAi =
    deps.analyzeWithAi ?? ((r, extraSignals) => analyze(r, { allowLlm: true, extraSignals }));
  const persistScan = deps.saveScan ?? saveScan;
  const upsertEvent = deps.upsertEvent ?? defaultUpsertEvent;

  const extraSignals = await getNetwork(req);
  const base = runHeuristic(req, extraSignals);
  const quickSignals: QuickSignalDto[] = base.signals.map(({ code, label }) => ({ code, label }));

  let finalRes: AnalyzeResponse = base;
  let aiSummary: AiSummaryDto | null = null;
  let scanId: string | null = null;

  const shouldTryAi =
    (params.autoAi || Boolean(params.input.runAi)) &&
    (Boolean(params.input.runAi) || base.score >= AUTO_AI_MIN_SCORE);

  if (shouldTryAi) {
    const withinUserLimit = await checkScanQuota(params.userId).catch(() => false);
    const withinGlobalCap = withinUserLimit ? await checkLlmAllowed().catch(() => false) : false;
    if (withinUserLimit && withinGlobalCap) {
      finalRes = await runAi(req, extraSignals).catch(() => base);
      const savedId = await persistScan(params.userId, req, finalRes).catch(() => undefined);
      scanId = savedId ?? null;
      aiSummary = buildSanitizedAiSummary(savedId ? { ...finalRes, scanId: savedId } : finalRes);
    }
  }

  const senderLabel = sanitizeSender(params.input.sender);
  const excerpt = makeInboxExcerpt(params.input.content);
  const contentHash = createHash("sha256").update(params.input.content).digest("hex");
  const receivedAt = params.input.receivedAt ? new Date(params.input.receivedAt) : new Date();

  const event = await upsertEvent({
    userId: params.userId,
    channelId: params.channelId,
    source: params.source,
    platform: params.input.platform,
    senderLabel,
    excerpt,
    contentHash,
    quickScore: base.score,
    quickLevel: base.level,
    quickSignals,
    aiSummary,
    scanId,
    receivedAt,
    refreshTimestamp: Boolean(params.input.refreshTimestamp),
  });

  const effectiveScore = aiSummary ? aiSummary.score : base.score;
  const effectiveLevel = aiSummary ? aiSummary.level : base.level;

  return {
    event,
    shouldAlert: effectiveScore >= ALERT_MIN_SCORE,
    verdict: {
      score: effectiveScore,
      level: effectiveLevel,
      recommendation: finalRes.recommendation,
      model: finalRes.model,
      signals: aiSummary ? aiSummary.signals : quickSignals,
    },
  };
}

export async function listInboxEvents(
  userId: string,
  opts: { since?: Date; limit?: number } = {}
): Promise<InboxEventDto[]> {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 100);
  const rows = await db.inboxEvent.findMany({
    where: {
      userId,
      ...(opts.since ? { receivedAt: { gt: opts.since } } : {}),
    },
    orderBy: { receivedAt: "desc" },
    take: limit,
  });
  return rows.map(rowToDto);
}

export async function markInboxEventRead(userId: string, eventId: string): Promise<boolean> {
  const res = await db.inboxEvent.updateMany({
    where: { id: eventId, userId, readAt: null },
    data: { readAt: new Date() },
  });
  return res.count > 0;
}

export async function deleteInboxEvent(userId: string, eventId: string): Promise<boolean> {
  const res = await db.inboxEvent.deleteMany({ where: { id: eventId, userId } });
  return res.count > 0;
}

export async function clearInboxEvents(userId: string): Promise<number> {
  const res = await db.inboxEvent.deleteMany({ where: { userId } });
  return res.count;
}
