/**
 * Measures the detection modes on the same samples (samples.json, hard_samples.json when present, expanded_samples.json).
 *
 *   npx tsx --env-file=.env.local eval/run-hybrid.ts --mode heuristic|hybrid|nova [--limit N]
 *
 * heuristic  rules only, no network.
 * hybrid     the V2 flow: heuristic, routing, and the model only for routed scans.
 * nova       the model on every scan, with no rules. Positive = verdict scam/suspicious with a verified scam quote.
 *
 * hybrid and nova call the AI proxy (TRUSTPAY_AI_PROXY_URL, TRUSTPAY_AI_PROXY_SECRET), cost tokens and take minutes.
 * Without the proxy they print "NOT MEASURED" and stop: no Nova figure is ever estimated here.
 * Per-sample results (no message text) go to eval/out/ so two runs can be compared.
 * Samples were written with the rules, so the numbers are a regression check, not real-world accuracy.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAiProxyConfigured } from "../src/lib/env";
import { analyze, type RouteEvent } from "../src/lib/risk/analyze";
import { verifiedEvidence } from "../src/lib/risk/decision";
import { analyzeHeuristic } from "../src/lib/risk/heuristic";
import { assessWithLlm } from "../src/lib/risk/llm";
import { proxySend } from "../src/lib/risk/proxy";
import { analyzeRequestSchema } from "../src/lib/risk/schema";

type Sample = { id: string; type: string; label: "scam" | "safe"; content: string; scenario?: string };
const load = (name: string) => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8")) as Sample[];
const hardUrl = new URL("./hard_samples.json", import.meta.url);
let samples = [...load("./samples.json"), ...(existsSync(hardUrl) ? load("./hard_samples.json") : []), ...load("./expanded_samples.json")];

const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const mode = arg("--mode") ?? "hybrid";
const limit = Number(arg("--limit") ?? 0);
if (limit > 0) samples = samples.slice(0, limit);
if (!["heuristic", "hybrid", "nova"].includes(mode)) throw new Error("--mode must be heuristic, hybrid or nova");

if (mode !== "heuristic" && !isAiProxyConfigured()) {
  console.log(`mode=${mode}: the AI proxy is not configured, so Nova was NOT MEASURED. No figures are given.`);
  console.log("Set TRUSTPAY_AI_PROXY_URL and TRUSTPAY_AI_PROXY_SECRET (for example with --env-file=.env.local) and run again.");
  process.exit(0);
}

async function main(): Promise<void> {
  type Row = { id: string; label: string; scenario?: string; predicted: boolean; ms: number; ai: string };
  const rows: Row[] = [];
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

  for (const s of samples) {
    const req = analyzeRequestSchema.parse({ type: s.type, content: s.content });
    const t0 = performance.now();
    let predicted = false;
    let ai = "none";
    if (mode === "heuristic") {
      predicted = analyzeHeuristic(req).level !== "safe";
    } else if (mode === "hybrid") {
      let event: RouteEvent | undefined;
      const r = await analyze(req, { engine: "v2", onRoute: (e) => (event = e) });
      predicted = r.level !== "safe";
      ai = event ? `${event.path}:${event.ai}` : "none";
    } else {
      try {
        const a = await assessWithLlm(req, analyzeHeuristic(req), "ambiguous_band", proxySend);
        const scamQuotes = verifiedEvidence(req.content, a).filter((e) => e.supports === "scam");
        predicted = (a.verdict === "scam" || a.verdict === "suspicious") && scamQuotes.length > 0;
        ai = a.verdict;
      } catch {
        ai = "failed";
      }
      await pause(150);
    }
    rows.push({ id: s.id, label: s.label, scenario: s.scenario, predicted, ms: performance.now() - t0, ai });
  }

  const count = (f: (r: Row) => boolean) => rows.filter(f).length;
  const tp = count((r) => r.predicted && r.label === "scam");
  const fp = count((r) => r.predicted && r.label === "safe");
  const fn = count((r) => !r.predicted && r.label === "scam");
  const tn = count((r) => !r.predicted && r.label === "safe");
  const ms = rows.map((r) => r.ms).sort((a, b) => a - b);
  const p95 = ms[Math.min(ms.length - 1, Math.floor(ms.length * 0.95))] ?? 0;
  const modelCalled = count((r) => r.ai.startsWith("nova:") || mode === "nova");
  const fallbacks = count((r) => r.ai.endsWith(":failed") || r.ai.endsWith(":unavailable") || r.ai === "failed");

  console.log(`mode=${mode} samples=${rows.length} TP=${tp} FP=${fp} FN=${fn} TN=${tn}`);
  console.log(`precision=${(tp / (tp + fp || 1)).toFixed(3)} recall=${(tp / (tp + fn || 1)).toFixed(3)} FPR=${(fp / (fp + tn || 1)).toFixed(3)} FNR=${(fn / (tp + fn || 1)).toFixed(3)}`);
  console.log(`latency ms: avg=${(ms.reduce((a, b) => a + b, 0) / (ms.length || 1)).toFixed(1)} p95=${p95.toFixed(1)}`);
  console.log(`model invocation rate=${((100 * modelCalled) / rows.length).toFixed(1)}% fallback rate=${((100 * fallbacks) / (modelCalled || 1)).toFixed(1)}% of model calls`);
  const wrong = rows.filter((r) => r.predicted !== (r.label === "scam"));
  console.log(`wrong (${wrong.length}): ${wrong.map((r) => `${r.id}${r.label === "scam" ? "(FN)" : "(FP)"}`).join(" ")}`);

  mkdirSync(new URL("./out/", import.meta.url), { recursive: true });
  writeFileSync(new URL(`./out/${mode}-${Date.now()}.json`, import.meta.url), JSON.stringify(rows, null, 1));
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
