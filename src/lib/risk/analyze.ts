import { isAiProxyConfigured } from "@/lib/env";
import { analyzeHeuristic } from "./heuristic";
import { analyzeWithLlm, breakerOpen, recordResult, type Send } from "./llm";
import { networkSignals, type NetworkOptions } from "./network";
import { proxySend } from "./proxy";
import { analyzeResponseSchema, type AnalyzeRequest, type AnalyzeResponse, type WeightedSignal } from "./schema";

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
  } = {}
): Promise<AnalyzeResponse> {
  // Network detectors are opt-in so tests and offline callers never touch the network.
  const network = opts.network
    ? await networkSignals(req, opts.network === true ? {} : opts.network).catch(() => [])
    : [];
  const base = analyzeResponseSchema.parse(analyzeHeuristic(req, [...(opts.extraSignals ?? []), ...network]));
  // An injected `send` (tests) counts as configured; otherwise the proxy URL and secret must be set.
  const enabled = opts.send ? true : isAiProxyConfigured();
  if (!enabled || opts.allowLlm === false || breakerOpen()) return base;

  try {
    const merged = await analyzeWithLlm(req, base, opts.send ?? proxySend);
    recordResult(true);
    return analyzeResponseSchema.parse(merged);
  } catch {
    recordResult(false);
    return base;
  }
}