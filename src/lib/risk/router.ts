import type { ContextFlags } from "./context";
import type { AnalyzeRequest, AnalyzeResponse } from "./schema";
import { allLexicalSoft, hasHardSignal, hasInjectionSignal } from "./signals";

/**
 * V2 routing. Decides, from the heuristic result and the message context, whether the model is worth a call.
 * Pure function: no network, no clock, no state. The heuristic path stays the fast path for clear cases.
 */

export type RouteReason =
  | "url_deterministic" // URL scans are decided by the domain checks only
  | "ai_security_flag" // the content tries to instruct the analyzer: never ask the model to lower anything
  | "verified_evidence" // verified structural evidence: nothing the model could change
  | "context_conflict" // risk wording that may be a warning, a victim story or education
  | "strong_heuristic" // clear, consistent heuristic evidence
  | "indirect_code" // asks for a code without the word OTP
  | "ambiguous_band" // some signal, but too little to decide
  | "nosignal_semantic" // no rule fired but money, a payment step and an offer appear together
  | "clear"; // nothing to check

export type Route = { path: "heuristic" | "nova"; reason: RouteReason };

/** Score range where one or two weak signals fired and the heuristic cannot tell. Below 35 is `safe`. */
const AMBIGUOUS_MIN = 15;
const AMBIGUOUS_MAX = 34;
const STRONG_SCORE = 70;

export function routeScan(req: AnalyzeRequest, base: AnalyzeResponse, ctx: ContextFlags): Route {
  const codes = base.signals.map((s) => s.code);

  if (req.type === "url") return { path: "heuristic", reason: "url_deterministic" };
  if (hasInjectionSignal(codes)) return { path: "heuristic", reason: "ai_security_flag" };
  if (hasHardSignal(codes)) return { path: "heuristic", reason: "verified_evidence" };

  // Warning, victim story or education that happens to contain scam wording: ask the model, even at a high score.
  if (ctx.warning && allLexicalSoft(codes)) return { path: "nova", reason: "context_conflict" };

  if (base.score >= STRONG_SCORE) return { path: "heuristic", reason: "strong_heuristic" };

  if (codes.length > 0 && ctx.indirectCodeHint && !codes.includes("otp_request")) {
    return { path: "nova", reason: "indirect_code" };
  }

  // A lone transfer_request is an everyday message ("ck cho mình nhé"), not worth a model call.
  if (base.score >= AMBIGUOUS_MIN && base.score <= AMBIGUOUS_MAX && codes.some((c) => c !== "transfer_request")) {
    return { path: "nova", reason: "ambiguous_band" };
  }

  if (base.score < AMBIGUOUS_MIN && ctx.semanticSuspect) return { path: "nova", reason: "nosignal_semantic" };

  return { path: "heuristic", reason: "clear" };
}
