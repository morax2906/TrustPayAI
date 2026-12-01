import type { ConverseCommandOutput } from "@aws-sdk/client-bedrock-runtime";
import { getAiProxyConfig, type AiProxyConfig } from "@/lib/env";
import type { Send } from "./llm";

/**
 * Server-side HTTP transport to the AI proxy (API Gateway -> Lambda -> Bedrock Nova Lite).
 * Contract: lambda/README.md. This is the only place that talks to the proxy, and it must stay server-only:
 * the secret never goes to the browser and the browser never calls the proxy.
 *
 * Any failure throws an AiProxyError. The callers already treat a throw as "model unavailable": they
 * record it in the circuit breaker and return the heuristic result. Nothing from the request (prompts,
 * tool input), the response body or the secret is logged or put in an error message.
 */

const SECRET_HEADER = "x-trustpay-secret";
const TIMEOUT_HEADER = "x-trustpay-timeout-ms";
/** Bounds accepted by the proxy for x-trustpay-timeout-ms. */
const MIN_TIMEOUT_MS = 500;
const MAX_TIMEOUT_MS = 25_000;

export type AiProxyErrorKind =
  | "not_configured" // URL or secret missing
  | "unauthorized" // 401: the secret does not match the one in Lambda
  | "invalid_request" // 400, 405, 413: the app sent something the proxy refuses (a bug)
  | "throttled" // 429
  | "timeout" // 504 from the proxy, or the app's own deadline / abort
  | "server_error" // 500: proxy misconfigured
  | "upstream" // 502 and any other unexpected status
  | "network" // could not reach the proxy
  | "invalid_response"; // 200 with a body that is not a Converse result

/** The message holds only fixed codes, so it is safe to log. */
export class AiProxyError extends Error {
  readonly kind: AiProxyErrorKind;
  readonly status?: number;
  constructor(kind: AiProxyErrorKind, status?: number) {
    super(status ? `ai_proxy_${kind}_${status}` : `ai_proxy_${kind}`);
    this.name = "AiProxyError";
    this.kind = kind;
    this.status = status;
  }
}

function kindForStatus(status: number): AiProxyErrorKind {
  if (status === 400 || status === 405 || status === 413) return "invalid_request";
  if (status === 401) return "unauthorized";
  if (status === 429) return "throttled";
  if (status === 500) return "server_error";
  if (status === 504) return "timeout";
  return "upstream";
}

/** Fixed-code logging only: kind, HTTP status and the proxy's short error code. Never content or secrets. */
function fail(kind: AiProxyErrorKind, status?: number, code?: string): AiProxyError {
  console.warn(JSON.stringify({ event: "ai_proxy_error", kind, status, code }));
  return new AiProxyError(kind, status);
}

/** Short machine code from an error body such as {"error":"invalid_request","reason":"..."}. */
async function readErrorCode(res: Response): Promise<string | undefined> {
  try {
    const body: unknown = await res.json();
    if (typeof body !== "object" || body === null) return undefined;
    const { error, reason } = body as { error?: unknown; reason?: unknown };
    const safe = (v: unknown) => (typeof v === "string" && /^[a-z0-9_]{1,40}$/.test(v) ? v : undefined);
    const e = safe(error);
    const r = safe(reason);
    return e && r ? `${e}:${r}` : e;
  } catch {
    return undefined;
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Maps the proxy body to the part of ConverseCommandOutput the app reads. `$metadata` is left empty:
 * there is no AWS request ID or HTTP metadata on this side, and none is made up.
 */
export function toConverseOutput(data: unknown): ConverseCommandOutput | null {
  if (!isObj(data) || !isObj(data.output) || !isObj(data.output.message)) return null;
  const { role, content } = data.output.message;
  if (typeof role !== "string" || !Array.isArray(content)) return null;
  if (data.stopReason !== undefined && typeof data.stopReason !== "string") return null;
  if (data.usage !== undefined && !isObj(data.usage)) return null;
  return {
    $metadata: {},
    output: { message: { role: role as "assistant", content: content as never } },
    stopReason: data.stopReason as ConverseCommandOutput["stopReason"],
    usage: data.usage as ConverseCommandOutput["usage"],
    metrics: undefined,
  };
}

export type ProxyDeps = {
  fetchImpl?: typeof fetch;
  getConfig?: () => AiProxyConfig | null;
};

export function createProxySend(deps: ProxyDeps = {}): Send {
  return async (input, signal, options) => {
    const config = (deps.getConfig ?? getAiProxyConfig)();
    if (!config) throw fail("not_configured");

    // The app never chooses the model. Whatever a caller put in `modelId` is dropped here.
    const body: Record<string, unknown> = { ...input };
    delete body.modelId;

    const headers: Record<string, string> = {
      "content-type": "application/json",
      [SECRET_HEADER]: config.secret,
    };
    if (typeof options?.timeoutMs === "number" && Number.isFinite(options.timeoutMs)) {
      const ms = Math.min(Math.max(Math.round(options.timeoutMs), MIN_TIMEOUT_MS), MAX_TIMEOUT_MS);
      headers[TIMEOUT_HEADER] = String(ms);
    }

    try {
      const res = await (deps.fetchImpl ?? fetch)(config.url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal,
        cache: "no-store",
        // A redirect would forward the secret header to another host.
        redirect: "error",
      });
      if (!res.ok) throw fail(kindForStatus(res.status), res.status, await readErrorCode(res));

      let data: unknown;
      try {
        data = await res.json();
      } catch (e) {
        if (signal.aborted) throw e;
        throw fail("invalid_response", res.status);
      }
      const out = toConverseOutput(data);
      if (!out) throw fail("invalid_response", res.status);
      return out;
    } catch (e) {
      if (e instanceof AiProxyError) throw e;
      // Aborted by the caller's deadline (also while reading the body), or the network failed.
      throw signal.aborted ? fail("timeout") : fail("network");
    }
  };
}

/** Production transport. Reads TRUSTPAY_AI_PROXY_URL and TRUSTPAY_AI_PROXY_SECRET on every call. */
export const proxySend: Send = createProxySend();
