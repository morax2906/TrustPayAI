import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { MODEL_ID, SECRET_HEADER, TIMEOUT_HEADER, TOOL_LIMITS, type ToolName } from "./config";
import { createHandler } from "./handler";
import { SECRET, bedrockOutput, eventFor, mockClient, requestFor } from "./test-fixtures";

const TOOLS = Object.keys(TOOL_LIMITS) as ToolName[];

let logs: string[] = [];
const realLog = console.log;
beforeEach(() => {
  logs = [];
  console.log = (...args: unknown[]) => void logs.push(args.map(String).join(" "));
});
afterEach(() => {
  console.log = realLog;
});

function setup(impl?: Parameters<typeof mockClient>[0]) {
  const m = mockClient(impl);
  return { ...m, handler: createHandler({ getClient: () => m.client, secret: SECRET }) };
}

function parse(body: string): Record<string, unknown> {
  return JSON.parse(body) as Record<string, unknown>;
}

test("forwards each of the three tools and keeps output, stopReason and usage", async () => {
  for (const tool of TOOLS) {
    const { handler, calls } = setup(async () => bedrockOutput(tool, { answer: "ok" }));
    const res = await handler(eventFor(requestFor(tool)));
    assert.equal(res.statusCode, 200, tool);
    assert.equal(calls.length, 1, tool);
    const body = parse(res.body);
    assert.deepEqual(Object.keys(body).sort(), ["output", "stopReason", "usage"]);
    assert.equal(body.stopReason, "tool_use");
    assert.deepEqual(body.usage, { inputTokens: 120, outputTokens: 30, totalTokens: 150 });
    const content = (body.output as { message: { role: string; content: Array<{ toolUse: { name: string; input: unknown } }> } }).message;
    assert.equal(content.role, "assistant");
    assert.equal(content.content[0].toolUse.name, tool);
    assert.deepEqual(content.content[0].toolUse.input, { answer: "ok" });
  }
});

test("the model is always Nova Lite, and a caller cannot choose another", async () => {
  const { handler, calls } = setup();
  assert.equal((await handler(eventFor(requestFor("report_risk", { modelId: undefined })))).statusCode, 200);
  assert.equal(calls[0].input.modelId, MODEL_ID);
  const res = await handler(eventFor(requestFor("report_risk", { modelId: "anthropic.claude-haiku-5-5" })));
  assert.equal(res.statusCode, 400);
  assert.equal(parse(res.body).reason, "model_not_allowed");
  assert.equal(calls.length, 1, "no second Bedrock call");
});

test("token limits are enforced per tool", async () => {
  for (const tool of TOOLS) {
    const limit = TOOL_LIMITS[tool];
    const { handler, calls } = setup();
    const over = await handler(eventFor(requestFor(tool, { inferenceConfig: { maxTokens: limit + 1 } })));
    assert.equal(over.statusCode, 400, tool);
    assert.equal(calls.length, 0, tool);
    const exact = await handler(eventFor(requestFor(tool, { inferenceConfig: { maxTokens: limit } })));
    assert.equal(exact.statusCode, 200, tool);
    const { inferenceConfig: _omit, ...noConfig } = requestFor(tool);
    await handler(eventFor(noConfig));
    assert.deepEqual(
      calls.map((c) => c.input.inferenceConfig?.maxTokens),
      [limit, limit],
      tool
    );
  }
});

test("a missing or wrong secret is rejected before Bedrock is called", async () => {
  const { handler, calls } = setup();
  const body = requestFor("report_risk");
  assert.equal((await handler(eventFor(body, {}))).statusCode, 401);
  assert.equal((await handler(eventFor(body, { [SECRET_HEADER]: "wrong" }))).statusCode, 401);
  assert.equal((await handler(eventFor(body, { [SECRET_HEADER]: `${SECRET}x` }))).statusCode, 401);
  assert.equal((await handler({ ...eventFor(body), headers: null })).statusCode, 401);
  assert.equal(calls.length, 0);
});

test("authentication runs before validation, so a bad body with no secret is still 401", async () => {
  const { handler } = setup();
  const res = await handler(eventFor("not json", {}));
  assert.equal(res.statusCode, 401);
  assert.deepEqual(parse(res.body), { error: "unauthorized" });
});

test("the header name is case-insensitive", async () => {
  const { handler } = setup();
  const res = await handler(eventFor(requestFor("report_risk"), { "X-TrustPay-Secret": SECRET }));
  assert.equal(res.statusCode, 200);
});

test("a missing or short server secret fails closed", async () => {
  const m = mockClient();
  for (const secret of ["", "short"]) {
    const handler = createHandler({ getClient: () => m.client, secret });
    const res = await handler(eventFor(requestFor("report_risk"), { [SECRET_HEADER]: secret }));
    assert.equal(res.statusCode, 500);
  }
  assert.equal(m.calls.length, 0);
});

test("an unsupported tool is rejected with 400 and Bedrock is not called", async () => {
  const { handler, calls } = setup();
  const body = requestFor("report_risk");
  body.toolConfig = {
    tools: [{ toolSpec: { name: "run_shell", inputSchema: { json: { type: "object" } } } }],
    toolChoice: { tool: { name: "run_shell" } },
  };
  const res = await handler(eventFor(body));
  assert.equal(res.statusCode, 400);
  assert.equal(parse(res.body).reason, "tool_not_allowed");
  assert.equal(calls.length, 0);
});

test("only POST is accepted, and the body must be present, JSON and small", async () => {
  const { handler, calls } = setup();
  const get = { ...eventFor(requestFor("report_risk")), requestContext: { http: { method: "GET" } } };
  assert.equal((await handler(get)).statusCode, 405);
  assert.equal((await handler({ ...eventFor(requestFor("report_risk")), requestContext: undefined, httpMethod: "PUT" })).statusCode, 405);
  assert.equal((await handler({ ...eventFor({}), body: null })).statusCode, 400);
  assert.equal((await handler(eventFor("{ not json"))).statusCode, 400);
  const big = await handler(eventFor(JSON.stringify({ pad: "x".repeat(70_000) })));
  assert.equal(big.statusCode, 413);
  assert.equal(calls.length, 0);
});

test("a base64 encoded body is decoded", async () => {
  const { handler, calls } = setup();
  const event = eventFor(requestFor("assign_categories"));
  const res = await handler({ ...event, body: Buffer.from(event.body as string, "utf8").toString("base64"), isBase64Encoded: true });
  assert.equal(res.statusCode, 200);
  assert.equal(calls.length, 1);
});

test("Bedrock errors become non-2xx and the AWS message is not exposed", async () => {
  const leak = "arn:aws:iam::123456789012:user/secret-user is not authorized";
  const cases: Array<[string, number, string]> = [
    ["AccessDeniedException", 502, "upstream_error"],
    ["ValidationException", 502, "upstream_error"],
    ["ModelErrorException", 502, "upstream_error"],
    ["ThrottlingException", 429, "upstream_throttled"],
    ["ServiceQuotaExceededException", 429, "upstream_throttled"],
  ];
  for (const [name, status, code] of cases) {
    const { handler } = setup(async () => {
      const e = new Error(leak);
      e.name = name;
      throw e;
    });
    const res = await handler(eventFor(requestFor("report_risk")));
    assert.equal(res.statusCode, status, name);
    assert.deepEqual(parse(res.body), { error: code }, name);
    assert.ok(!res.body.includes("arn:aws"), name);
  }
  const plain = setup(async () => {
    throw "not an Error object";
  });
  assert.equal((await plain.handler(eventFor(requestFor("report_risk")))).statusCode, 502);
});

test("a response without output content is a 502", async () => {
  const { handler } = setup(async () => ({ $metadata: {}, stopReason: "end_turn", usage: undefined }) as never);
  const res = await handler(eventFor(requestFor("report_risk")));
  assert.equal(res.statusCode, 502);
});

test("the caller's deadline aborts the Bedrock call and returns 504", async () => {
  const { handler, calls } = setup(
    (_input, signal) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener("abort", () => {
          const e = new Error("aborted");
          e.name = "AbortError";
          reject(e);
        });
      })
  );
  const res = await handler(eventFor(requestFor("report_risk"), { [SECRET_HEADER]: SECRET, [TIMEOUT_HEADER]: "500" }));
  assert.equal(res.statusCode, 504);
  assert.deepEqual(parse(res.body), { error: "upstream_timeout" });
  assert.equal(calls[0].signal?.aborted, true);
});

test("the Lambda deadline also limits the Bedrock call", async () => {
  const { handler } = setup(
    (_input, signal) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(new Error("whatever")));
      })
  );
  const started = Date.now();
  const res = await handler(eventFor(requestFor("report_risk")), { getRemainingTimeInMillis: () => 450 });
  assert.equal(res.statusCode, 504);
  assert.ok(Date.now() - started < 2_000);
});

test("an invalid timeout header is rejected", async () => {
  const { handler, calls } = setup();
  for (const bad of ["abc", "-5", "1e3", ""]) {
    const res = await handler(eventFor(requestFor("report_risk"), { [SECRET_HEADER]: SECRET, [TIMEOUT_HEADER]: bad }));
    assert.equal(res.statusCode, 400, bad);
  }
  assert.equal(calls.length, 0);
});

test("logs never contain the secret, the request content or the model output", async () => {
  const marker = "SENSITIVE-OTP-MARKER-8842";
  const modelMarker = "MODEL-OUTPUT-MARKER-7731";
  const ok = setup(async () => bedrockOutput("answer_question", { answer: modelMarker }));
  await ok.handler(eventFor(requestFor("answer_question", { messages: [{ role: "user", content: [{ text: marker }] }] })));
  const bad = setup();
  await bad.handler(eventFor(requestFor("report_risk"), { [SECRET_HEADER]: "wrong-secret-value" }));
  const failing = setup(async () => {
    throw new Error(`boom ${marker}`);
  });
  await failing.handler(eventFor(requestFor("report_risk", { messages: [{ role: "user", content: [{ text: marker }] }] })));
  assert.ok(logs.length >= 3);
  const all = logs.join("\n");
  for (const secret of [marker, modelMarker, SECRET, "wrong-secret-value"]) assert.ok(!all.includes(secret), secret);
});
