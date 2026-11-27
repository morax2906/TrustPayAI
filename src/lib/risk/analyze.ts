import { isBedrockConfigured } from "@/lib/env";
import { analyzeHeuristic } from "./heuristic";
import { analyzeWithHaiku, bedrockSend, breakerOpen, recordResult, type Send } from "./llm";
import { networkSignals, type NetworkOptions } from "./network";
import { analyzeResponseSchema, type AnalyzeRequest, type AnalyzeResponse } from "./schema";

/**
 * Entry point of the risk engine. The deterministic layer always runs. When Bedrock is
 * configured, Haiku aggregates and explains; any failure or timeout returns the heuristic result.
 */
export async function analyze(
  req: AnalyzeRequest,
  opts: { send?: Send; modelId?: string; allowLlm?: boolean; network?: boolean | NetworkOptions } = {}
): Promise<AnalyzeResponse> {
  // Network detectors (RDAP, Safe Browsing) are opt-in so tests and offline callers never touch the network.
  const extra = opts.network
    ? await networkSignals(req, opts.network === true ? {} : opts.network).catch(() => [])
    : [];
  const base = analyzeResponseSchema.parse(analyzeHeuristic(req, extra));
  const modelId = opts.modelId ?? process.env.BEDROCK_MODEL_ID;
  const enabled = opts.send ? Boolean(modelId) : isBedrockConfigured();
  if (!enabled || !modelId || opts.allowLlm === false || breakerOpen()) return base;

  try {
    const merged = await analyzeWithHaiku(req, base, modelId, opts.send ?? bedrockSend);
    recordResult(true);
    return analyzeResponseSchema.parse(merged);
  } catch {
    recordResult(false);
    return base;
  }
}
