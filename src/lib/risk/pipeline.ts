import { getRiskEngine } from "@/lib/env";
import { analyze, type RouteEvent } from "./analyze";
import { saveScan } from "./history";
import { networkSignals } from "./network";
import type { AnalyzeRequest, AnalyzeResponse, SpendingContext, WeightedSignal } from "./schema";
import { limitedHistoryNote, loadSpendingProfile, spendingSignals } from "./spending";

/** Fixed codes only: never the content, the signals' evidence or user data. */
function logRoute(event: RouteEvent): void {
  console.info(JSON.stringify({ event: "risk_route", path: event.path, reason: event.reason, ai: event.ai }));
}

/**
 * Full scan for a signed-in user: context lookups in parallel (spending history, RDAP,
 * Safe Browsing), then the two-layer engine, then best-effort history. Any lookup that
 * fails or times out is skipped, so the scan still returns.
 */
export async function runScan(
  userId: string,
  req: AnalyzeRequest,
  opts: { allowLlm: boolean }
): Promise<AnalyzeResponse> {
  const [spending, external] = await Promise.all([
    req.amount
      ? loadSpendingProfile(userId, req.recipient)
          .then((p) => spendingSignals(req.amount as number, p))
          .catch(() => null)
      : Promise.resolve(null),
    networkSignals(req).catch((): WeightedSignal[] => []),
  ]);

  const extraSignals = [...(spending?.signals ?? []), ...external];
  const result = withSpending(await analyze(req, { allowLlm: opts.allowLlm, extraSignals, engine: getRiskEngine(), onRoute: logRoute }), spending?.context);

  // History is best effort: a failed write must not hide the result from the user.
  const scanId = await saveScan(userId, req, result).catch(() => undefined);
  return scanId ? { ...result, scanId } : result;
}

/** Attaches the spending context. With little history, confidence is capped and the reason is stated. */
export function withSpending(result: AnalyzeResponse, ctx: SpendingContext | undefined): AnalyzeResponse {
  if (!ctx) return result;
  if (!ctx.limitedHistory) return { ...result, spending: ctx };
  return {
    ...result,
    spending: ctx,
    confidence: Math.min(result.confidence, 0.6),
    recommendation: `${result.recommendation} ${limitedHistoryNote(ctx)}`.slice(0, 1000),
  };
}