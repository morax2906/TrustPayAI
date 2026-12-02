import { isAiProxyConfigured } from "@/lib/env";
import { analyzeHeuristic } from "./heuristic";
import { extractContext, type ContextFlags } from "./context";
import { combine, type DecisionOutcome } from "./decision";
import { analyzeWithLlm, assessWithLlm, breakerOpen, recordResult, type Send } from "./llm";
import { networkSignals, type NetworkOptions } from "./network";
import { proxySend } from "./proxy";
import { routeScan, type Route } from "./router";
import { analyzeResponseSchema, type AnalyzeRequest, type AnalyzeResponse, type WeightedSignal } from "./schema";

/** What happened to a V2 scan. Fixed codes only: safe to log. */
export type RouteEvent = {
  path: Route["path"];
  reason: Route["reason"];
  /** "skipped" = heuristic path, "unavailable" = model wanted but not usable, "failed" = model call or output failed. */
  ai: "skipped" | "unavailable" | "failed" | DecisionOutcome;
};

const NO_CONTEXT: ContextFlags = { warning: false, unnegatedRequest: false, indirectCodeHint: false, semanticSuspect: false };

/**
 * Entry point of the risk engine. The deterministic layer always runs. When Bedrock is
 * configured, the model (Nova Lite through the AI proxy) aggregates and explains; any failure or timeout
 * returns the heuristic result.
 * `extraSignals` are deterministic findings computed by the caller (spending history, URL lookups).
 * `network` runs the RDAP / Safe Browsing detectors here instead; the scan pipeline runs them
 * itself (in parallel with the spending lookup) and passes them as `extraSignals`.
 */
export async function analyze(
  req: AnalyzeRequest,
  opts: {
    send?: Send;
    allowLlm?: boolean;
    extraSignals?: WeightedSignal[];
    network?: boolean | NetworkOptions;
    /** "v1": the model sees every scan (default here, so existing callers keep their behaviour). "v2": routed. */
    engine?: "v1" | "v2";
    /** Called once per V2 scan with the routing outcome. */
    onRoute?: (event: RouteEvent) => void;
  } = {}
): Promise<AnalyzeResponse> {
  // Network detectors are opt-in so tests and offline callers never touch the network.
  const network = opts.network
    ? await networkSignals(req, opts.network === true ? {} : opts.network).catch(() => [])
    : [];
  const base = analyzeResponseSchema.parse(analyzeHeuristic(req, [...(opts.extraSignals ?? []), ...network]));
  // An injected `send` (tests) counts as configured; otherwise the proxy URL and secret must be set.
  const enabled = opts.send ? true : isAiProxyConfigured();
  const usable = enabled && opts.allowLlm !== false && !breakerOpen();

  if (opts.engine === "v2") {
    const ctx = req.type === "url" ? NO_CONTEXT : extractContext(req.content);
    const route = routeScan(req, base, ctx);
    if (route.path === "heuristic") {
      opts.onRoute?.({ ...route, ai: "skipped" });
      return base;
    }
    if (!usable) {
      opts.onRoute?.({ ...route, ai: "unavailable" });
      return base;
    }
    try {
      const ai = await assessWithLlm(req, base, route.reason, opts.send ?? proxySend);
      recordResult(true);
      const decision = combine(req, base, ai, ctx);
      opts.onRoute?.({ ...route, ai: decision.outcome });
      return analyzeResponseSchema.parse(decision.result);
    } catch {
      recordResult(false);
      opts.onRoute?.({ ...route, ai: "failed" });
      return base;
    }
  }

  if (!usable) return base;

  try {
    const merged = await analyzeWithLlm(req, base, opts.send ?? proxySend);
    recordResult(true);
    return analyzeResponseSchema.parse(merged);
  } catch {
    recordResult(false);
    return base;
  }
}