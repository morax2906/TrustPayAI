import { z } from "zod";
import { normalizeAccount } from "@/lib/account-number";

/** Request body of POST /api/analyze. `amount` and `recipient` are optional additions (pre-transfer check). */
export const analyzeRequestSchema = z.object({
  type: z.enum(["message", "url", "image_text"]),
  content: z.string().trim().min(1).max(5000),
  context: z.literal("pre_transfer").optional(),
  // Amount the user is about to send, in VND. Compared with the user's own spending history.
  amount: z.number().int().positive().max(2_000_000_000).optional(),
  recipient: z
    .object({
      name: z.string().trim().max(100).optional(),
      // Used only to look up past transfers. Never stored and never sent to the LLM.
      account: z
        .string()
        .trim()
        .max(30)
        .optional()
        .refine((v) => !v || normalizeAccount(v) !== null, "invalid_account"),
    })
    .optional(),
});
export type AnalyzeRequest = z.infer<typeof analyzeRequestSchema>;

export const signalSchema = z.object({
  code: z.string().min(1).max(64),
  label: z.string().min(1).max(200),
  // Quote from the source text or a factual finding that supports the signal.
  evidence: z.string().min(1).max(500),
});
export type Signal = z.infer<typeof signalSchema>;

export const levelSchema = z.enum(["safe", "caution", "high"]);
export type Level = z.infer<typeof levelSchema>;

/** How the requested amount compares with the user's own expenses. Present only when `amount` was sent. */
export const spendingContextSchema = z.object({
  // Expenses in the comparison window (last 90 days).
  historyCount: z.number().int().min(0),
  medianExpense: z.number().int().min(0).nullable(),
  maxExpense: z.number().int().min(0).nullable(),
  // amount / medianExpense, one decimal. Null without history.
  ratio: z.number().min(0).nullable(),
  // true = paid this recipient before, false = never, null = no recipient given.
  recipientSeen: z.boolean().nullable(),
  // Fewer than MIN_HISTORY expenses: the comparison is shown but not reliable.
  limitedHistory: z.boolean(),
});
export type SpendingContext = z.infer<typeof spendingContextSchema>;

/** Response body of POST /api/analyze. See README. `spending` and `scanId` are optional additions. */
export const analyzeResponseSchema = z.object({
  score: z.number().int().min(0).max(100),
  level: levelSchema,
  signals: z.array(signalSchema).max(20),
  recommendation: z.string().min(1).max(1000),
  confidence: z.number().min(0).max(1),
  model: z.enum(["nova", "heuristic"]),
  spending: spendingContextSchema.optional(),
  // Id of the saved scan, used by POST /api/chat. Missing when saving failed.
  scanId: z.string().optional(),
});
export type AnalyzeResponse = z.infer<typeof analyzeResponseSchema>;

/** Signal with its weight, as produced by the deterministic layer. */
export type WeightedSignal = Signal & { weight: number };

/** Shape the LLM layer must return. `evidence` lists quotes used; `model` is added by the server. */
export const llmOutputSchema = analyzeResponseSchema
  .omit({ model: true, spending: true, scanId: true })
  .extend({ evidence: z.array(z.string().max(500)).max(20) })
  .strict();
export type LlmOutput = z.infer<typeof llmOutputSchema>;

export function levelFromScore(score: number): Level {
  if (score >= 70) return "high";
  if (score >= 35) return "caution";
  return "safe";
}

/** What the model thinks the content is for. Used by the V2 contextual check (assessWithLlm). */
export const AI_INTENTS = [
  "request_sensitive_data",
  "request_payment",
  "lure_reward",
  "impersonate_authority",
  "educate_warn",
  "victim_narrative",
  "routine_notification",
  "casual_chat",
  "unclear",
] as const;
export const AI_ACTIONS = [
  "send_otp",
  "send_credentials",
  "transfer_money",
  "click_link",
  "install_app",
  "call_number",
  "send_id_photo",
  "none",
  "unknown",
] as const;

/**
 * Output of the V2 model check. Unknown intent or action values fall back to "unclear" / "unknown" instead of
 * failing the whole parse. Quotes and signal codes are verified by decision.ts, never trusted as they come.
 */
export const aiAssessmentSchema = z.object({
  verdict: z.enum(["scam", "suspicious", "benign", "abstain"]),
  confidence: z.number().min(0).max(1),
  intent: z.enum(AI_INTENTS).catch("unclear"),
  requestedAction: z.object({
    type: z.enum(AI_ACTIONS).catch("unknown"),
    directedAtReader: z.boolean(),
  }),
  evidence: z
    .array(
      z.object({
        quote: z.string().min(1).max(300),
        supports: z.enum(["scam", "benign", "context"]),
        signalCode: z.string().max(40).optional(),
      })
    )
    .max(6),
  explanation: z.string().max(300),
  uncertainty: z.object({
    level: z.enum(["low", "medium", "high"]),
    reasons: z.array(z.string().max(40)).max(4),
    missing: z.string().max(120),
  }),
});
export type AiAssessment = z.infer<typeof aiAssessmentSchema>;