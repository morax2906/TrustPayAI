import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { getAiProxyConfig, isAiProxyConfigured } from "@/lib/env";
import { categorizeBatchWithLlm } from "@/lib/transactions/categorize-llm";
import { analyze } from "./analyze";
import { answerWithLlm, answerQuestion, type StoredScan } from "./chat";
import { analyzeWithLlm, breakerOpen, resetBreaker } from "./llm";
import { AiProxyError, createProxySend, toConverseOutput, type AiProxyErrorKind } from "./proxy";
import { analyzeResponseSchema } from "./schema";
import { CHAT_DAILY_LIMIT, CATEGORIZE_DAILY_BATCHES, SCAN_DAILY_LIMIT, dailyAiCap } from "./usage";

const URL = "https://proxy.example.test/converse";
const SECRET = "unit-test-secret-0123456789-0123456789-abcd";
const config = () => ({ url: URL, secret: SECRET });

type Seen = { url: string; init: RequestInit; headers: Record<string, string>; body: Record<string, unknown> };

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function ok(toolName: string, input: unknown) {
  return {
    output: { message: { role: "assistant", content: [{ toolUse: { toolUseId: "t1", name: toolName, input } }] } },
    stopReason: "tool_use",
    usage: { inputTokens: 11, outputTokens: 7, totalTokens: 18 },
  };
}

/** A fake fetch. Records what the adapter sent and answers with `reply`. */
function fakeFetch(reply: (seen: Seen) => Response | Promise<Response>) {
  const seen: Seen[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const s: Seen = { url, init, headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) as Record<string, unknown> };
    seen.push(s);
    return reply(s);
  }) as unknown as typeof fetch;
  return { seen, send: createProxySend({ fetchImpl, getConfig: config }) };
}

const noSignal = () => new AbortController().signal;
const input = {
  system: [{ text: "system" }],
  messages: [{ role: "user" as const, content: [{ text: "user" }] }],
  toolConfig: { tools: [], toolChoice: { tool: { name: "answer_question" } } } as never,
  inferenceConfig: { maxTokens: 400 },
};

async function kindOf(p: Promise<unknown>): Promise<{ kind: AiProxyErrorKind; status?: number; message: string }> {
  try {
    await p;
  } catch (e) {
    assert.ok(e instanceof AiProxyError, `expected AiProxyError, got ${String(e)}`);
    return { kind: e.kind, status: e.status, message: e.message };
  }
  assert.fail("expected a rejection");
}

let logs: string[] = [];
const real = { log: console.log, warn: console.warn, error: console.error };
beforeEach(() => {
  logs = [];
  const sink = (...a: unknown[]) => void logs.push(a.map(String).join(" "));
  console.log = sink;
  console.warn = sink;
  console.error = sink;
  resetBreaker();
});
afterEach(() => {
  console.log = real.log;
  console.warn = real.warn;
  console.error = real.error;
  resetBreaker();
});

// 1-2. Configuration
test("proxy config needs a usable URL and a secret of at least 32 characters", () => {
  assert.deepEqual(getAiProxyConfig({ TRUSTPAY_AI_PROXY_URL: URL, TRUSTPAY_AI_PROXY_SECRET: SECRET } as never), { url: URL, secret: SECRET });
  const env = (url?: string, secret?: string) => ({ TRUSTPAY_AI_PROXY_URL: url, TRUSTPAY_AI_PROXY_SECRET: secret }) as never;
  assert.equal(getAiProxyConfig(env(undefined, SECRET)), null);
  assert.equal(getAiProxyConfig(env(URL, undefined)), null);
  assert.equal(getAiProxyConfig(env("", SECRET)), null);
  assert.equal(getAiProxyConfig(env(URL, "short")), null);
  assert.equal(getAiProxyConfig(env("not a url", SECRET)), null);
  assert.equal(getAiProxyConfig(env("http://proxy.example.test/converse", SECRET)), null, "plain http is refused");
  assert.ok(getAiProxyConfig(env("http://localhost:3999/converse", SECRET)), "plain http is fine for localhost");
  assert.equal(getAiProxyConfig({} as never), null);
});

test("isAiProxyConfigured follows the environment, and AWS keys are not needed", () => {
  const saved = { u: process.env.TRUSTPAY_AI_PROXY_URL, s: process.env.TRUSTPAY_AI_PROXY_SECRET };
  const aws = { a: process.env.AWS_ACCESS_KEY_ID, b: process.env.AWS_SECRET_ACCESS_KEY, m: process.env.BEDROCK_MODEL_ID };
  try {
    delete process.env.AWS_ACCESS_KEY_ID;
    delete process.env.AWS_SECRET_ACCESS_KEY;
    delete process.env.BEDROCK_MODEL_ID;
    delete process.env.TRUSTPAY_AI_PROXY_URL;
    delete process.env.TRUSTPAY_AI_PROXY_SECRET;
    assert.equal(isAiProxyConfigured(), false);
    process.env.TRUSTPAY_AI_PROXY_URL = URL;
    assert.equal(isAiProxyConfigured(), false, "URL alone is not enough");
    process.env.TRUSTPAY_AI_PROXY_SECRET = SECRET;
    assert.equal(isAiProxyConfigured(), true);
  } finally {
    for (const [k, v] of [
      ["TRUSTPAY_AI_PROXY_URL", saved.u],
      ["TRUSTPAY_AI_PROXY_SECRET", saved.s],
      ["AWS_ACCESS_KEY_ID", aws.a],
      ["AWS_SECRET_ACCESS_KEY", aws.b],
      ["BEDROCK_MODEL_ID", aws.m],
    ] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test("without configuration the adapter refuses to call and the engine stays on heuristics", async () => {
  let called = false;
  const send = createProxySend({
    getConfig: () => null,
    fetchImpl: (async () => {
      called = true;
      return json(200, {});
    }) as unknown as typeof fetch,
  });
  assert.equal((await kindOf(send(input, noSignal()))).kind, "not_configured");
  assert.equal(called, false);

  const saved = { u: process.env.TRUSTPAY_AI_PROXY_URL, s: process.env.TRUSTPAY_AI_PROXY_SECRET };
  delete process.env.TRUSTPAY_AI_PROXY_URL;
  delete process.env.TRUSTPAY_AI_PROXY_SECRET;
  try {
    const r = await analyze({ type: "message", content: "Gửi mã OTP ngay để nhận quà" });
    assert.equal(r.model, "heuristic");
    const c: StoredScan = { score: 5, level: "safe", confidence: 0.4, signals: [] };
    assert.equal((await answerQuestion(c, "vì sao?")).model, "heuristic");
  } finally {
    if (saved.u !== undefined) process.env.TRUSTPAY_AI_PROXY_URL = saved.u;
    if (saved.s !== undefined) process.env.TRUSTPAY_AI_PROXY_SECRET = saved.s;
  }
});

// 3-5. Request and response
test("sends POST to the proxy URL with JSON content type and the secret header", async () => {
  const { seen, send } = fakeFetch(() => json(200, ok("answer_question", { answer: "x" })));
  await send(input, noSignal());
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, URL);
  assert.equal(seen[0].init.method, "POST");
  assert.equal(seen[0].headers["content-type"], "application/json");
  assert.equal(seen[0].headers["x-trustpay-secret"], SECRET);
  assert.equal(seen[0].init.redirect, "error", "a redirect must not carry the secret to another host");
  assert.equal(seen[0].init.cache, "no-store");
});

test("the timeout header is sent only when the caller gives a deadline, and stays inside the proxy bounds", async () => {
  const { seen, send } = fakeFetch(() => json(200, ok("answer_question", {})));
  await send(input, noSignal());
  await send(input, noSignal(), { timeoutMs: 5000 });
  await send(input, noSignal(), { timeoutMs: 100 });
  await send(input, noSignal(), { timeoutMs: 999_999 });
  await send(input, noSignal(), { timeoutMs: Number.NaN });
  assert.equal(seen[0].headers["x-trustpay-timeout-ms"], undefined);
  assert.equal(seen[1].headers["x-trustpay-timeout-ms"], "5000");
  assert.equal(seen[2].headers["x-trustpay-timeout-ms"], "500");
  assert.equal(seen[3].headers["x-trustpay-timeout-ms"], "25000");
  assert.equal(seen[4].headers["x-trustpay-timeout-ms"], undefined);
});

test("the Converse request is sent as is, without any model ID", async () => {
  const { seen, send } = fakeFetch(() => json(200, ok("answer_question", {})));
  await send({ ...input, modelId: "anthropic.claude-haiku-5-5" } as never, noSignal());
  const body = seen[0].body;
  assert.equal("modelId" in body, false);
  assert.deepEqual(body.system, input.system);
  assert.deepEqual(body.messages, input.messages);
  assert.deepEqual(body.toolConfig, input.toolConfig);
  assert.deepEqual(body.inferenceConfig, input.inferenceConfig);
});

test("all three tools send their own request and read tool_use back", async () => {
  const scanReq = { type: "message" as const, content: "Gửi mã OTP ngay để nhận quà từ công ty ABC" };
  const scan = fakeFetch(() =>
    json(200, ok("report_risk", { score: 80, level: "high", signals: [{ code: "gift_bait", label: "Dụ nhận quà", evidence: "nhận quà từ công ty ABC" }], evidence: [], recommendation: "Không gửi OTP.", confidence: 0.9 }))
  );
  const res = await analyze(scanReq, { send: scan.send });
  assert.equal(res.model, "nova");
  assert.deepEqual((scan.seen[0].body.toolConfig as { toolChoice: unknown }).toolChoice, { tool: { name: "report_risk" } });
  assert.equal((scan.seen[0].body.inferenceConfig as { maxTokens: number }).maxTokens, 800);

  const chat = fakeFetch(() => json(200, ok("answer_question", { answer: "Vì có yêu cầu OTP." })));
  const stored: StoredScan = { score: 85, level: "high", confidence: 0.8, signals: [{ code: "otp_request", label: "Yêu cầu OTP" }] };
  assert.equal(await answerWithLlm(stored, "Vì sao?", chat.send), "Vì có yêu cầu OTP.");
  assert.deepEqual((chat.seen[0].body.toolConfig as { toolChoice: unknown }).toolChoice, { tool: { name: "answer_question" } });
  assert.equal((chat.seen[0].body.inferenceConfig as { maxTokens: number }).maxTokens, 400);

  const cat = fakeFetch(() => json(200, ok("assign_categories", { items: [{ i: 0, category: "food" }] })));
  assert.deepEqual(await categorizeBatchWithLlm(["Highlands Coffee"], cat.send), ["food"]);
  assert.deepEqual((cat.seen[0].body.toolConfig as { toolChoice: unknown }).toolChoice, { tool: { name: "assign_categories" } });
  assert.equal((cat.seen[0].body.inferenceConfig as { maxTokens: number }).maxTokens, 1000);

  for (const w of [scan, chat, cat]) assert.equal(w.seen[0].headers["x-trustpay-timeout-ms"], "5000");
});

test("a tool_use response keeps output.message, stopReason and token usage", async () => {
  const { send } = fakeFetch(() => json(200, ok("answer_question", { answer: "x" })));
  const out = await send(input, noSignal());
  assert.deepEqual(out.output?.message, {
    role: "assistant",
    content: [{ toolUse: { toolUseId: "t1", name: "answer_question", input: { answer: "x" } } }],
  });
  assert.equal(out.stopReason, "tool_use");
  assert.deepEqual(out.usage, { inputTokens: 11, outputTokens: 7, totalTokens: 18 });
  assert.deepEqual(out.$metadata, {}, "no request ID or HTTP metadata is made up");
});

test("toConverseOutput rejects bodies that are not a Converse result", () => {
  assert.equal(toConverseOutput(null), null);
  assert.equal(toConverseOutput("x"), null);
  assert.equal(toConverseOutput({}), null);
  assert.equal(toConverseOutput({ output: {} }), null);
  assert.equal(toConverseOutput({ output: { message: { role: "assistant" } } }), null);
  assert.equal(toConverseOutput({ output: { message: { role: "assistant", content: "x" } } }), null);
  assert.equal(toConverseOutput({ output: { message: { role: "assistant", content: [] } }, stopReason: 5 }), null);
  assert.equal(toConverseOutput({ output: { message: { role: "assistant", content: [] } }, usage: "x" }), null);
  assert.ok(toConverseOutput({ output: { message: { role: "assistant", content: [] } } }));
});

// 6. HTTP errors
test("HTTP errors from the proxy become typed errors", async () => {
  const table: Array<[number, AiProxyErrorKind]> = [
    [400, "invalid_request"],
    [401, "unauthorized"],
    [405, "invalid_request"],
    [413, "invalid_request"],
    [429, "throttled"],
    [500, "server_error"],
    [502, "upstream"],
    [503, "upstream"],
    [504, "timeout"],
  ];
  for (const [status, kind] of table) {
    const { send } = fakeFetch(() => json(status, { error: "whatever" }));
    const r = await kindOf(send(input, noSignal()));
    assert.equal(r.kind, kind, String(status));
    assert.equal(r.status, status);
  }
});

test("a 200 with an unusable body is invalid_response", async () => {
  const bad = [
    () => new Response("not json", { status: 200 }),
    () => json(200, { nope: true }),
    () => json(200, { output: { message: { role: "assistant", content: "x" } } }),
  ];
  for (const reply of bad) {
    const { send } = fakeFetch(reply);
    assert.equal((await kindOf(send(input, noSignal()))).kind, "invalid_response");
  }
});

// 9. Timeout, abort and network
test("an aborted signal becomes a timeout error and reaches fetch", async () => {
  const controller = new AbortController();
  let passed: AbortSignal | null | undefined;
  const { send } = fakeFetch(
    (s) =>
      new Promise<Response>((_resolve, reject) => {
        passed = s.init.signal;
        s.init.signal?.addEventListener("abort", () => {
          const e = new Error("aborted");
          e.name = "AbortError";
          reject(e);
        });
      })
  );
  const pending = kindOf(send(input, controller.signal));
  setTimeout(() => controller.abort(), 20);
  assert.equal((await pending).kind, "timeout");
  assert.equal(passed, controller.signal);

  const already = new AbortController();
  already.abort();
  const { send: send2 } = fakeFetch(() => {
    const e = new Error("aborted");
    e.name = "AbortError";
    throw e;
  });
  assert.equal((await kindOf(send2(input, already.signal))).kind, "timeout");
});

test("an abort while the body is being read is a timeout", async () => {
  const controller = new AbortController();
  const { send } = fakeFetch(
    () =>
      ({
        ok: true,
        status: 200,
        json: async () => {
          controller.abort();
          const e = new Error("aborted");
          e.name = "AbortError";
          throw e;
        },
      }) as unknown as Response
  );
  assert.equal((await kindOf(send(input, controller.signal))).kind, "timeout");
});

test("a network failure is a network error", async () => {
  const { send } = fakeFetch(() => {
    throw new TypeError("fetch failed");
  });
  assert.equal((await kindOf(send(input, noSignal()))).kind, "network");
});

// 7. Fallback and circuit breaker through the real callers
test("errors from the proxy fall back to heuristics in scan and chat, and the breaker opens after 3", async () => {
  const scam = { type: "message" as const, content: "Gửi mã OTP ngay để nhận quà từ công ty ABC" };
  const stored: StoredScan = { score: 85, level: "high", confidence: 0.8, signals: [{ code: "otp_request", label: "OTP" }] };
  let calls = 0;
  const { send } = fakeFetch(() => {
    calls += 1;
    return json(401, { error: "unauthorized" });
  });

  assert.equal((await analyze(scam, { send })).model, "heuristic");
  assert.equal((await answerQuestion(stored, "vì sao?", { send })).model, "heuristic");
  assert.equal(breakerOpen(), false);
  assert.equal((await analyze(scam, { send })).model, "heuristic");
  assert.equal(breakerOpen(), true, "3 failures open the breaker");
  const before = calls;
  assert.equal((await analyze(scam, { send })).model, "heuristic");
  assert.equal((await answerQuestion(stored, "vì sao?", { send })).model, "heuristic");
  assert.equal(calls, before, "no call while the breaker is open");
});

test("analyze and chat use the production transport when no send is given", async () => {
  const saved = { u: process.env.TRUSTPAY_AI_PROXY_URL, s: process.env.TRUSTPAY_AI_PROXY_SECRET, f: globalThis.fetch };
  process.env.TRUSTPAY_AI_PROXY_URL = URL;
  process.env.TRUSTPAY_AI_PROXY_SECRET = SECRET;
  const seen: string[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    seen.push(`${init.method} ${url}`);
    return json(200, ok("answer_question", { answer: "Trả lời thử." }));
  }) as unknown as typeof fetch;
  try {
    const stored: StoredScan = { score: 85, level: "high", confidence: 0.8, signals: [{ code: "otp_request", label: "OTP" }] };
    const r = await answerQuestion(stored, "vì sao?");
    assert.deepEqual(r, { answer: "Trả lời thử.", model: "nova" });
    assert.deepEqual(seen, [`POST ${URL}`]);
  } finally {
    globalThis.fetch = saved.f;
    for (const [k, v] of [["TRUSTPAY_AI_PROXY_URL", saved.u], ["TRUSTPAY_AI_PROXY_SECRET", saved.s]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

// 12. Logs
test("logs and error messages never contain the secret, the prompt or the proxy body", async () => {
  const marker = "SENSITIVE-PROMPT-MARKER-5521";
  const leak = "BODY-LEAK-MARKER-9910";
  const withPrompt = { ...input, messages: [{ role: "user" as const, content: [{ text: marker }] }] };
  const replies: Array<() => Response> = [
    () => json(401, { error: "unauthorized", reason: leak }),
    () => json(400, { error: "invalid_request", reason: "max_tokens_exceeded", detail: leak }),
    () => new Response(`<html>${leak}</html>`, { status: 502 }),
    () => json(200, { output: leak }),
    () => new Response(leak, { status: 200 }),
  ];
  const messages: string[] = [];
  for (const reply of replies) {
    const { send } = fakeFetch(reply);
    messages.push((await kindOf(send(withPrompt, noSignal()))).message);
  }
  const net = fakeFetch(() => {
    throw new TypeError(`fetch failed ${marker} ${SECRET}`);
  });
  messages.push((await kindOf(net.send(withPrompt, noSignal()))).message);

  assert.ok(logs.length >= 6, "failures are logged");
  const everything = [...logs, ...messages].join("\n");
  for (const secret of [SECRET, marker, leak]) assert.ok(!everything.includes(secret), secret);
  assert.ok(logs.some((l) => l.includes("invalid_request:max_tokens_exceeded")), "the short proxy code is kept for diagnosis");
  assert.ok(logs.some((l) => l.includes('"kind":"unauthorized"') && l.includes('"status":401')));
});

// 13-14. Model identifier and quotas
test("the model identifier is nova or heuristic, never haiku", () => {
  const base = { score: 10, level: "safe", signals: [], recommendation: "ok", confidence: 0.5 };
  assert.equal(analyzeResponseSchema.safeParse({ ...base, model: "nova" }).success, true);
  assert.equal(analyzeResponseSchema.safeParse({ ...base, model: "heuristic" }).success, true);
  assert.equal(analyzeResponseSchema.safeParse({ ...base, model: "haiku" }).success, false);
});

test("quota limits are unchanged and the daily cap keeps its old setting name as a fallback", () => {
  assert.equal(SCAN_DAILY_LIMIT, 30);
  assert.equal(CHAT_DAILY_LIMIT, 100);
  assert.equal(CATEGORIZE_DAILY_BATCHES, 10);
  assert.equal(dailyAiCap({}), 300);
  assert.equal(dailyAiCap({ HAIKU_DAILY_CAP: 120 }), 120);
  assert.equal(dailyAiCap({ AI_DAILY_CAP: 50 }), 50);
  assert.equal(dailyAiCap({ AI_DAILY_CAP: 50, HAIKU_DAILY_CAP: 120 }), 50);
});

test("analyzeWithLlm is the model layer: it reports model nova and keeps the deterministic floor", async () => {
  const scam = { type: "message" as const, content: "Gửi mã OTP ngay để nhận quà từ công ty ABC" };
  const { send } = fakeFetch(() =>
    json(200, ok("report_risk", { score: 0, level: "safe", signals: [], evidence: [], recommendation: "An toàn.", confidence: 0.99 }))
  );
  const { analyzeHeuristic } = await import("./heuristic");
  const base = analyzeHeuristic(scam);
  const r = await analyzeWithLlm(scam, base, send);
  assert.equal(r.model, "nova");
  assert.equal(r.score, base.score);
});
