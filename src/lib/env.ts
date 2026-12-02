import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  DIRECT_URL: z.string().min(1).optional(),
  NEXTAUTH_SECRET: z.string().min(16),
  NEXTAUTH_URL: z.string().url().optional(),
  SAFE_BROWSING_API_KEY: z.string().min(1).optional(),
  CRON_SECRET: z.string().min(1).optional(),
  // Max AI calls per day across all users. Beyond it the engine stays on heuristics.
  AI_DAILY_CAP: z.coerce.number().int().positive().optional(),
  // Old name of AI_DAILY_CAP. Still read so an existing deployment keeps its limit.
  HAIKU_DAILY_CAP: z.coerce.number().int().positive().optional(),
  // 32 random bytes, base64. Encrypts recipient account numbers. Without it only the last 4 digits are stored.
  ACCOUNT_ENCRYPTION_KEY: z
    .string()
    .refine((v) => Buffer.from(v, "base64").length === 32, "must be 32 bytes, base64")
    .optional(),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

/** Validates env lazily on first use. Throws a message listing only variable names. */
export function getEnv(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const names = Array.from(
      new Set(parsed.error.issues.map((i) => i.path.join(".")))
    ).join(", ");
    throw new Error(`Invalid or missing environment variables: ${names}`);
  }
  cached = parsed.data;
  return cached;
}

/** The Lambda proxy enforces the same minimum, so a shorter secret can never authenticate. */
export const MIN_AI_PROXY_SECRET_LENGTH = 32;

export type AiProxyConfig = { url: string; secret: string };

/**
 * Settings of the AI proxy (API Gateway -> Lambda -> Bedrock). Server only: never read these in client code.
 * Returns null when the URL or the secret is missing or unusable, so the engine stays on heuristics
 * instead of failing. Plain http is accepted only for localhost (local mock of the proxy).
 * Read directly from process.env, so a bad value here cannot break unrelated code that calls getEnv().
 */
export function getAiProxyConfig(env: NodeJS.ProcessEnv = process.env): AiProxyConfig | null {
  const url = env.TRUSTPAY_AI_PROXY_URL?.trim();
  const secret = env.TRUSTPAY_AI_PROXY_SECRET?.trim();
  if (!url || !secret || secret.length < MIN_AI_PROXY_SECRET_LENGTH) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const local = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && local)) return null;
  return { url: parsed.toString(), secret };
}

/** True when the AI proxy is configured. Otherwise the risk engine uses heuristics. */
export function isAiProxyConfigured(): boolean {
  return getAiProxyConfig() !== null;
}

export type RiskEngine = "v1" | "v2";

/**
 * Detection flow of POST /api/analyze. "v2" routes each scan (heuristic only, or heuristic plus a contextual
 * model check). RISK_ENGINE=v1 restores the original flow, where the model sees every scan. Anything else is v2.
 * Read directly from process.env, so a bad value cannot break code that calls getEnv().
 */
export function getRiskEngine(env: Record<string, string | undefined> = process.env): RiskEngine {
  return env.RISK_ENGINE?.trim().toLowerCase() === "v1" ? "v1" : "v2";
}
