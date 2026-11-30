import { ConverseCommand, type ConverseCommandOutput } from "@aws-sdk/client-bedrock-runtime";
import { secretsMatch } from "./auth";
import {
  DEADLINE_MARGIN_MS,
  DEFAULT_TIMEOUT_MS,
  MAX_BODY_BYTES,
  MAX_TIMEOUT_MS,
  MIN_SECRET_LENGTH,
  MIN_TIMEOUT_MS,
  SECRET_ENV,
  SECRET_HEADER,
  TIMEOUT_HEADER,
} from "./config";
import { validateRequest } from "./validate";

/**
 * Thin Bedrock Converse proxy. It authenticates the caller, validates the request, forwards it to the
 * fixed Nova Lite model and returns `output`, `stopReason` and `usage`. It holds no business logic, no
 * database access and no AWS keys: credentials come from the Lambda execution role.
 *
 * Works behind API Gateway HTTP API (payload 2.0) and REST API (payload 1.0), and with direct invocation.
 * Errors are non-2xx with a short code. Nothing from the request, the model output or AWS errors is logged.
 */

export interface ProxyEvent {
  httpMethod?: string;
  requestContext?: { http?: { method?: string } };
  headers?: Record<string, string | undefined> | null;
  body?: string | null;
  isBase64Encoded?: boolean;
}

export interface ProxyResult {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

export interface LambdaContextLike {
  getRemainingTimeInMillis?: () => number;
}

/** The part of BedrockRuntimeClient the proxy uses. Tests pass a mock. */
export interface BedrockLike {
  send(command: ConverseCommand, options?: { abortSignal?: AbortSignal }): Promise<ConverseCommandOutput>;
}

export interface HandlerDeps {
  getClient: () => BedrockLike;
  /** Overrides the secret from the environment. Used by tests. */
  secret?: string;
}

const THROTTLE_ERRORS = new Set(["ThrottlingException", "TooManyRequestsException", "ServiceQuotaExceededException"]);

function respond(statusCode: number, body: unknown): ProxyResult {
  return {
    statusCode,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
    body: JSON.stringify(body),
  };
}

/** Structured log line. Only fixed codes, numbers and error class names: never request or model content. */
function log(fields: Record<string, string | number | undefined>): void {
  console.log(JSON.stringify(fields));
}

function lowerCaseHeaders(headers: ProxyEvent["headers"]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers ?? {})) if (typeof v === "string") out[k.toLowerCase()] = v;
  return out;
}

export function createHandler(deps: HandlerDeps) {
  return async function handler(event: ProxyEvent, context?: LambdaContextLike): Promise<ProxyResult> {
    const started = Date.now();
    const fail = (status: number, error: string, extra: Record<string, string> = {}): ProxyResult => {
      log({ event: "rejected", status, code: error, reason: extra.reason, latencyMs: Date.now() - started });
      return respond(status, { error, ...extra });
    };

    // A missing method (direct invocation, Lambda Console test) is allowed. A present one must be POST.
    const method = (event.requestContext?.http?.method ?? event.httpMethod)?.toUpperCase();
    if (method !== undefined && method !== "POST") return fail(405, "method_not_allowed");

    // Fail closed when the secret is missing or weak.
    const expected = deps.secret ?? process.env[SECRET_ENV];
    if (!expected || expected.length < MIN_SECRET_LENGTH) return fail(500, "server_error");

    // Authentication comes before any parsing, so unauthenticated callers learn nothing about validation.
    const headers = lowerCaseHeaders(event.headers);
    if (!secretsMatch(headers[SECRET_HEADER], expected)) return fail(401, "unauthorized");

    if (typeof event.body !== "string" || event.body.length === 0) return fail(400, "invalid_request", { reason: "empty_body" });
    const raw = event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body;
    if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) return fail(413, "payload_too_large");

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return fail(400, "invalid_request", { reason: "invalid_json" });
    }
    const checked = validateRequest(parsed);
    if (!checked.ok) return fail(400, "invalid_request", { reason: checked.reason });

    // Deadline: the caller's value (header), bounded, and never later than the Lambda deadline.
    let timeoutMs = DEFAULT_TIMEOUT_MS;
    const requested = headers[TIMEOUT_HEADER];
    if (requested !== undefined) {
      const n = Number(requested);
      if (!/^\d{1,6}$/.test(requested) || !Number.isFinite(n)) return fail(400, "invalid_request", { reason: "invalid_timeout" });
      timeoutMs = Math.min(Math.max(n, MIN_TIMEOUT_MS), MAX_TIMEOUT_MS);
    }
    const remaining = context?.getRemainingTimeInMillis?.();
    if (typeof remaining === "number") timeoutMs = Math.max(Math.min(timeoutMs, remaining - DEADLINE_MARGIN_MS), 100);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let out: ConverseCommandOutput;
    try {
      out = await deps.getClient().send(new ConverseCommand(checked.input), { abortSignal: controller.signal });
    } catch (e) {
      const name = e instanceof Error ? e.name : "UnknownError";
      const timedOut = controller.signal.aborted || name === "AbortError" || name === "TimeoutError";
      const status = timedOut ? 504 : THROTTLE_ERRORS.has(name) ? 429 : 502;
      const code = timedOut ? "upstream_timeout" : status === 429 ? "upstream_throttled" : "upstream_error";
      log({ event: "upstream_failed", status, code, tool: checked.toolName, errorName: name, latencyMs: Date.now() - started });
      // The AWS error message is never returned to the caller.
      return respond(status, { error: code });
    } finally {
      clearTimeout(timer);
    }

    const message = out.output?.message;
    if (!message || !Array.isArray(message.content)) {
      log({ event: "upstream_invalid", status: 502, tool: checked.toolName, latencyMs: Date.now() - started });
      return respond(502, { error: "upstream_error" });
    }

    log({
      event: "converse",
      status: 200,
      tool: checked.toolName,
      stopReason: out.stopReason,
      inputTokens: out.usage?.inputTokens,
      outputTokens: out.usage?.outputTokens,
      latencyMs: Date.now() - started,
    });
    // Only the fields the callers read (output.message.content) plus stopReason and usage.
    return respond(200, {
      output: { message: { role: message.role, content: message.content } },
      stopReason: out.stopReason,
      usage: out.usage,
    });
  };
}
