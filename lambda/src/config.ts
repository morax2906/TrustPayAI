/**
 * Fixed server-side settings of the Bedrock proxy. Callers can never change these:
 * the model and the per-tool token limits are decided here, not by the request.
 */

export const MODEL_ID = "apac.amazon.nova-lite-v1:0";
export const REGION = "ap-southeast-1";

/** Allowed tools and their maxTokens limit. Same values as the callers in src/lib. */
export const TOOL_LIMITS = {
  report_risk: 800, // src/lib/risk/llm.ts
  answer_question: 400, // src/lib/risk/chat.ts
  assign_categories: 1000, // src/lib/transactions/categorize-llm.ts
} as const;
export type ToolName = keyof typeof TOOL_LIMITS;

export function isToolName(name: unknown): name is ToolName {
  return typeof name === "string" && Object.hasOwn(TOOL_LIMITS, name);
}

/** Request size limits. The app sends well below these (scan content is at most 5000 characters). */
export const MAX_BODY_BYTES = 64 * 1024;
export const MAX_SYSTEM_CHARS = 8_000;
export const MAX_USER_TEXT_CHARS = 20_000;
export const MAX_TOOL_DESCRIPTION_CHARS = 500;
export const MAX_SCHEMA_JSON_CHARS = 8_000;

/** Bedrock call deadline. The caller may ask for a shorter or longer one inside these bounds. */
export const DEFAULT_TIMEOUT_MS = 4_500;
export const MIN_TIMEOUT_MS = 500;
export const MAX_TIMEOUT_MS = 25_000;
/** Time kept back from the Lambda deadline so a timeout response can still be returned. */
export const DEADLINE_MARGIN_MS = 300;

export const SECRET_HEADER = "x-trustpay-secret";
export const TIMEOUT_HEADER = "x-trustpay-timeout-ms";
export const SECRET_ENV = "PROXY_SHARED_SECRET";
export const MIN_SECRET_LENGTH = 32;
