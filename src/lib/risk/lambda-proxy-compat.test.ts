import assert from "node:assert/strict";
import { test } from "node:test";
import { MODEL_ID, SECRET_HEADER, TIMEOUT_HEADER, TOOL_LIMITS } from "../../../lambda/src/config";
import { createHandler } from "../../../lambda/src/handler";
import { bedrockOutput, mockClient } from "../../../lambda/src/test-fixtures";
import { categorizeBatchWithLlm } from "../transactions/categorize-llm";
import { answerWithLlm } from "./chat";
import { analyzeHeuristic } from "./heuristic";
import { analyzeWithLlm, type ConverseInput, type Send, type SendOptions } from "./llm";
import { createProxySend } from "./proxy";

/**
 * Guards the contract between the app and lambda/. The requests that the real callers build must be
 * accepted by the proxy unchanged, and the app's HTTP adapter must talk to the proxy handler correctly.
 * A change to a tool spec, a prompt shape or maxTokens in src/lib that the proxy would reject fails here.
 * The proxy runs in process and its Bedrock client is a mock, so no AWS credentials and no network are used.
 */

const SECRET = "compat-secret-0123456789-0123456789-abcdef";
const URL = "https://example.test/converse";

/** Runs a caller with a `send` that records the Converse input and stops. */
async function capture(run: (send: Send) => Promise<unknown>) {
  let input: ConverseInput | undefined;
  let options: SendOptions | undefined;
  const send: Send = async (i, _signal, o) => {
    input = i;
    options = o;
    throw new Error("stop");
  };
  await run(send).catch(() => undefined);
  assert.ok(input, "the caller never reached send");
  return { input, options };
}

/** The adapter wired to the proxy handler in process. Records what the adapter put on the wire. */
function wire(bedrock: Parameters<typeof mockClient>[0]) {
  const { client, calls } = mockClient(bedrock);
  const handler = createHandler({ getClient: () => client, secret: SECRET });
  const wireCalls: Array<{ url: string; method?: string; headers: Record<string, string>; body: Record<string, unknown> }> = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const headers = init.headers as Record<string, string>;
    wireCalls.push({ url, method: init.method, headers, body: JSON.parse(init.body as string) as Record<string, unknown> });
    const r = await handler({ requestContext: { http: { method: init.method } }, headers, body: init.body as string });
    return new Response(r.body, { status: r.statusCode, headers: r.headers });
  }) as unknown as typeof fetch;
  const send = createProxySend({ fetchImpl, getConfig: () => ({ url: URL, secret: SECRET }) });
  return { send, calls, wireCalls };
}

const scanReq = { type: "message" as const, content: "[Vietcombank] Tài khoản bị khóa, đăng nhập http://vcb-xacthuc.top và gửi mã OTP ngay" };
const storedScan = { score: 85, level: "high" as const, confidence: 0.8, signals: [{ code: "otp_request", label: "Yêu cầu mã OTP" }] };

test("scan request from analyzeWithLlm has no model ID and passes the proxy validation", async () => {
  const { input, options } = await capture((send) => analyzeWithLlm(scanReq, analyzeHeuristic(scanReq), send));
  assert.equal("modelId" in input, false);
  assert.equal(input.inferenceConfig?.maxTokens, TOOL_LIMITS.report_risk);
  assert.equal(options?.timeoutMs, 5000);
  const { send, calls } = wire(async () => bedrockOutput("report_risk", {}));
  await send(input, new AbortController().signal, options);
  assert.equal(calls[0].input.modelId, MODEL_ID);
  assert.deepEqual(calls[0].input.toolConfig, input.toolConfig);
  assert.deepEqual(calls[0].input.system, input.system);
  assert.deepEqual(calls[0].input.messages, input.messages);
});

test("chat request from answerWithLlm passes the proxy validation", async () => {
  const { input, options } = await capture((send) => answerWithLlm(storedScan, "Tôi nên làm gì?", send));
  assert.equal(input.inferenceConfig?.maxTokens, TOOL_LIMITS.answer_question);
  const { send, calls } = wire(async () => bedrockOutput("answer_question", { answer: "ok" }));
  await send(input, new AbortController().signal, options);
  assert.deepEqual(calls[0].input.toolConfig, input.toolConfig);
});

test("categorize request from categorizeBatchWithLlm passes the proxy validation", async () => {
  const { input, options } = await capture((send) => categorizeBatchWithLlm(["GRAB*TRIP HA NOI", "Highlands Coffee"], send));
  assert.equal(input.inferenceConfig?.maxTokens, TOOL_LIMITS.assign_categories);
  const { send, calls } = wire(async () => bedrockOutput("assign_categories", { items: [] }));
  await send(input, new AbortController().signal, options);
  assert.deepEqual(calls[0].input.toolConfig, input.toolConfig);
});

test("a full 40-row categorize batch and a 5000-character scan stay inside the proxy size limits", async () => {
  const rows = Array.from({ length: 40 }, (_, i) => `Thanh toán đơn hàng số ${i} tại cửa hàng ${"x".repeat(110)}`);
  const batch = await capture((send) => categorizeBatchWithLlm(rows, send));
  const w1 = wire(async () => bedrockOutput("assign_categories", { items: [] }));
  await w1.send(batch.input, new AbortController().signal, batch.options);

  const req = { type: "message" as const, content: "Vui lòng xác minh tài khoản ".repeat(180).slice(0, 5000) };
  const scan = await capture((send) => analyzeWithLlm(req, analyzeHeuristic(req), send));
  const w2 = wire(async () => bedrockOutput("report_risk", {}));
  await w2.send(scan.input, new AbortController().signal, scan.options);
  assert.equal(w1.calls.length + w2.calls.length, 2);
});

test("end to end through the adapter and the proxy: scan, chat and categorize", async () => {
  // Scan
  const scan = wire(async () =>
    bedrockOutput("report_risk", {
      score: 90,
      level: "high",
      signals: [{ code: "credential_bait", label: "Yêu cầu OTP", evidence: "gửi mã OTP ngay" }],
      evidence: ["gửi mã OTP ngay"],
      recommendation: "Không gửi mã OTP cho bất kỳ ai.",
      confidence: 0.9,
    })
  );
  const analyzed = await analyzeWithLlm(scanReq, analyzeHeuristic(scanReq), scan.send);
  assert.equal(analyzed.model, "nova");
  assert.equal(analyzed.level, "high");
  assert.ok(analyzed.signals.some((s) => s.code === "credential_bait"));

  // Chat
  const chat = wire(async () => bedrockOutput("answer_question", { answer: "Vì tin nhắn yêu cầu mã OTP." }));
  assert.equal(await answerWithLlm(storedScan, "Vì sao?", chat.send), "Vì tin nhắn yêu cầu mã OTP.");

  // Categorize
  const cat = wire(async () => bedrockOutput("assign_categories", { items: [{ i: 0, category: "transport" }, { i: 1, category: "food" }] }));
  assert.deepEqual(await categorizeBatchWithLlm(["GRAB*TRIP HA NOI", "Highlands Coffee"], cat.send), ["transport", "food"]);

  // What went over the wire
  for (const w of [scan, chat, cat]) {
    assert.equal(w.wireCalls.length, 1);
    const c = w.wireCalls[0];
    assert.equal(c.url, URL);
    assert.equal(c.method, "POST");
    assert.equal(c.headers["content-type"], "application/json");
    assert.equal(c.headers[SECRET_HEADER], SECRET);
    assert.equal(c.headers[TIMEOUT_HEADER], "5000");
    assert.equal("modelId" in c.body, false, "the app never sends a model ID");
    assert.deepEqual(Object.keys(c.body).sort(), ["inferenceConfig", "messages", "system", "toolConfig"]);
    assert.equal(w.calls[0].input.modelId, MODEL_ID, "the proxy chooses the model");
  }
});
