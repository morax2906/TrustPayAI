import type { ContextFlags } from "./context";
import { hasUnofficialUrl, recommendationFor } from "./heuristic";
import {
  levelFromScore,
  type AiAssessment,
  type AnalyzeRequest,
  type AnalyzeResponse,
  type Signal,
} from "./schema";
import { allLexicalSoft, MODEL_SIGNAL_CODES, MODEL_SIGNAL_LABELS, type ModelSignalCode } from "./signals";

/**
 * Policy that combines the heuristic result with the model's contextual assessment (V2). Pure function.
 *
 * - The model can raise a result only with a quote found in the original text and a known signal code,
 *   and never above `caution` by itself.
 * - The model can lower a result only when every condition of `canDowngrade` holds.
 * - Abstaining, or any assessment that fails validation, leaves the heuristic result as it is.
 * - Nothing here trusts model text: labels and recommendations come from fixed templates in the app.
 */

export type DecisionOutcome =
  | "abstained" // the model declined, or its evidence did not verify
  | "raised" // new evidence moved the result up to caution
  | "confirmed" // the model agrees with the heuristic
  | "downgraded" // all downgrade conditions held
  | "kept_with_doubt"; // the model reads it as benign but the conditions were not met

export type Decision = { result: AnalyzeResponse; outcome: DecisionOutcome };

/** Highest score the model can set on its own. A high score needs deterministic evidence. */
const MODEL_ONLY_CAP = 69;
const RAISE_FLOOR = 40;
const DOWNGRADE_CAP = 30;
const BENIGN_MIN_CONFIDENCE = 0.7;
const MIN_QUOTE_CHARS = 4;
const MIN_BENIGN_QUOTE_CHARS = 8;

const BENIGN_INTENTS = new Set(["educate_warn", "victim_narrative", "routine_notification"]);

const DOWNGRADE_RECOMMENDATION =
  "Nội dung này có vẻ là cảnh báo, kể lại sự việc hoặc thông báo thông thường, không yêu cầu bạn làm gì. Các cụm từ nhạy cảm được giữ lại bên dưới để bạn tự đối chiếu. Vẫn không cung cấp OTP, mật khẩu hay chuyển tiền cho người lạ.";
const DOUBT_NOTE =
  " AI cho rằng đây có thể là nội dung cảnh báo, nhưng chưa đủ căn cứ để hạ mức rủi ro. Hãy tự kiểm tra qua kênh chính thức.";

function normalize(s: string): string {
  return s.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
}

const isModelCode = (c: string | undefined): c is ModelSignalCode =>
  c !== undefined && (MODEL_SIGNAL_CODES as readonly string[]).includes(c);

type Quote = AiAssessment["evidence"][number];

/** Evidence whose quote really appears in the scanned text. */
export function verifiedEvidence(source: string, ai: AiAssessment, minChars = MIN_QUOTE_CHARS): Quote[] {
  const text = normalize(source);
  return ai.evidence.filter((e) => {
    const q = normalize(e.quote);
    return q.length >= minChars && text.includes(q);
  });
}

/**
 * All conditions for lowering a heuristic result. Each one is a separate check so a test can break exactly one.
 * Returns the names of the conditions that failed (empty means the downgrade is allowed).
 */
export function downgradeBlockers(
  req: AnalyzeRequest,
  base: AnalyzeResponse,
  ai: AiAssessment,
  ctx: ContextFlags
): string[] {
  const failed: string[] = [];
  const codes = base.signals.map((s) => s.code);
  const benignQuotes = verifiedEvidence(req.content, ai, MIN_BENIGN_QUOTE_CHARS).filter((e) => e.supports !== "scam");
  const scamQuotes = verifiedEvidence(req.content, ai).filter((e) => e.supports === "scam");

  if (ai.verdict !== "benign") failed.push("verdict_not_benign");
  if (req.type === "url") failed.push("url_input");
  if (req.context === "pre_transfer") failed.push("pre_transfer");
  if (!allLexicalSoft(codes)) failed.push("signals_not_all_soft");
  if (hasUnofficialUrl(req)) failed.push("unofficial_link");
  if (ctx.unnegatedRequest) failed.push("unnegated_request");
  if (!BENIGN_INTENTS.has(ai.intent)) failed.push("intent_not_benign");
  if (ai.requestedAction.directedAtReader) failed.push("action_directed_at_reader");
  if (benignQuotes.length === 0) failed.push("no_verified_benign_quote");
  if (scamQuotes.length > 0) failed.push("contradictory_evidence");
  if (ai.confidence < BENIGN_MIN_CONFIDENCE) failed.push("low_confidence");
  return failed;
}

export function combine(req: AnalyzeRequest, base: AnalyzeResponse, ai: AiAssessment, ctx: ContextFlags): Decision {
  const abstained = (): Decision => ({
    result: { ...base, confidence: Math.min(base.confidence, 0.5) },
    outcome: "abstained",
  });

  if (ai.verdict === "abstain") return abstained();

  if (ai.verdict === "benign") {
    if (downgradeBlockers(req, base, ai, ctx).length === 0) {
      return {
        outcome: "downgraded",
        result: {
          ...base,
          score: Math.min(base.score, DOWNGRADE_CAP),
          level: levelFromScore(Math.min(base.score, DOWNGRADE_CAP)),
          recommendation: DOWNGRADE_RECOMMENDATION,
          confidence: Math.min(ai.confidence, 0.7),
          model: "nova",
        },
      };
    }
    // Only a benign reading with no quote at all counts as an abstention.
    if (verifiedEvidence(req.content, ai).length === 0) return abstained();
    // Benign reading that cannot lower the result: keep the heuristic level, state the doubt.
    return {
      outcome: "kept_with_doubt",
      result: {
        ...base,
        confidence: Math.min(base.confidence, 0.55),
        recommendation: `${base.recommendation}${DOUBT_NOTE}`.slice(0, 1000),
        model: "nova",
      },
    };
  }

  // scam or suspicious: needs a verified quote that supports the scam reading.
  const scamQuotes = verifiedEvidence(req.content, ai).filter((e) => e.supports === "scam");
  if (scamQuotes.length === 0) return abstained();

  const have = new Set(base.signals.map((s) => s.code));
  const added: Signal[] = [];
  for (const q of scamQuotes) {
    if (!isModelCode(q.signalCode) || have.has(q.signalCode)) continue;
    have.add(q.signalCode);
    added.push({ code: q.signalCode, label: MODEL_SIGNAL_LABELS[q.signalCode], evidence: q.quote.trim().slice(0, 500) });
  }

  if (added.length === 0) {
    // Nothing new to show. If the heuristic already had evidence below caution and the model agrees with a verified
    // quote, that agreement is what lifts it to caution. Without any heuristic signal there is nothing to lift.
    if (base.signals.length === 0) return abstained();
    if (base.score >= 35) return { outcome: "confirmed", result: { ...base, model: "nova" } };
  }

  const floor = ai.verdict === "scam" ? RAISE_FLOOR : 35;
  const wanted = Math.max(base.score, floor);
  // Without deterministic evidence at 70 or more, the model alone cannot reach `high`.
  const score = base.score >= 70 ? base.score : Math.min(wanted, MODEL_ONLY_CAP);
  const level = levelFromScore(score);
  return {
    outcome: "raised",
    result: {
      ...base,
      score,
      level,
      signals: [...base.signals, ...added].slice(0, 20),
      recommendation: score > base.score ? recommendationFor(level, req.context === "pre_transfer") : base.recommendation,
      confidence: Math.min(ai.confidence, 0.75),
      model: "nova",
    },
  };
}
