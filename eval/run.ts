/**
 * Precision/recall of the risk engine on eval/samples.json. Run: npm run eval
 * Positive class = "scam". An engine verdict counts as positive when level is "caution" or "high".
 * Reports the heuristic engine, which needs no network. Misses are listed so rules can be improved.
 * Note: samples were written alongside the rules, so treat the numbers as a regression check,
 * not as an estimate of real-world accuracy.
 */
import { existsSync, readFileSync } from "node:fs";
import { extractContext } from "../src/lib/risk/context";
import { analyzeHeuristic } from "../src/lib/risk/heuristic";
import { routeScan } from "../src/lib/risk/router";
import { analyzeRequestSchema } from "../src/lib/risk/schema";

// scenario, difficulty and expectedSignals are optional extras (expanded_samples.json). This script reads only the first four.
type Sample = { id: string; type: string; label: "scam" | "safe"; content: string; scenario?: string };

const load = (name: string) => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8")) as Sample[];
// hard_samples.json is gitignored (local only). It is included when present.
const hardUrl = new URL("./hard_samples.json", import.meta.url);
// expanded_samples.json is tracked but is not part of the regression gate (eval.test.ts): it exposes known misses.
const samples = [
  ...load("./samples.json"),
  ...(existsSync(hardUrl) ? load("./hard_samples.json") : []),
  ...load("./expanded_samples.json"),
];

let tp = 0, fp = 0, fn = 0, tn = 0;
const errors: string[] = [];
const byScenario = new Map<string, { n: number; wrong: number }>();
// V2 routing, measured on the same samples: how often the model would be called, and signal activations by label.
const NO_CONTEXT = { warning: false, unnegatedRequest: false, indirectCodeHint: false, semanticSuspect: false };
const routes = new Map<string, number>();
let modelRoutes = 0;
const activation = new Map<string, { scam: number; safe: number }>();
for (const s of samples) {
  const req = analyzeRequestSchema.parse({ type: s.type, content: s.content });
  const r = analyzeHeuristic(req);
  const predicted = r.level !== "safe";
  const actual = s.label === "scam";
  const route = routeScan(req, r, req.type === "url" ? NO_CONTEXT : extractContext(req.content));
  routes.set(route.reason, (routes.get(route.reason) ?? 0) + 1);
  if (route.path === "nova") modelRoutes++;
  for (const sig of r.signals) {
    const row = activation.get(sig.code) ?? { scam: 0, safe: 0 };
    row[s.label]++;
    activation.set(sig.code, row);
  }
  if (s.scenario) {
    const row = byScenario.get(s.scenario) ?? { n: 0, wrong: 0 };
    row.n++;
    if (predicted !== actual) row.wrong++;
    byScenario.set(s.scenario, row);
  }
  if (predicted && actual) tp++;
  else if (predicted && !actual) { fp++; errors.push(`FALSE POSITIVE ${s.id} score=${r.score} signals=${r.signals.map((x) => x.code).join(",")}`); }
  else if (!predicted && actual) { fn++; errors.push(`MISSED ${s.id} score=${r.score}`); }
  else tn++;
}
const precision = tp + fp === 0 ? 1 : tp / (tp + fp);
const recall = tp + fn === 0 ? 1 : tp / (tp + fn);
console.log(`samples=${samples.length} TP=${tp} FP=${fp} FN=${fn} TN=${tn}`);
console.log(`precision=${precision.toFixed(3)} recall=${recall.toFixed(3)}`);
console.log(`false_positive_rate=${(fp + tn === 0 ? 0 : fp / (fp + tn)).toFixed(3)} false_negative_rate=${(tp + fn === 0 ? 0 : fn / (tp + fn)).toFixed(3)}`);
for (const [name, row] of Array.from(byScenario).sort()) console.log(`scenario ${name}: n=${row.n} wrong=${row.wrong}`);
console.log(`v2 route: model called for ${modelRoutes}/${samples.length} (${((100 * modelRoutes) / samples.length).toFixed(1)}%) ${JSON.stringify(Object.fromEntries(routes))}`);
for (const code of ["advance_fee_request", "premium_sms_lure"]) {
  const a = activation.get(code) ?? { scam: 0, safe: 0 };
  console.log(`signal ${code}: on scam=${a.scam} on safe=${a.safe}`);
}
for (const e of errors) console.log(e);
if (process.argv.includes("--strict") && (fp > 0 || fn > 0)) process.exit(1);
