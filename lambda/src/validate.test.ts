import assert from "node:assert/strict";
import { test } from "node:test";
import { MODEL_ID, TOOL_LIMITS, type ToolName } from "./config";
import { requestFor } from "./test-fixtures";
import { validateRequest } from "./validate";

const TOOLS = Object.keys(TOOL_LIMITS) as ToolName[];

function reason(body: unknown): string | null {
  const r = validateRequest(body);
  return r.ok ? null : r.reason;
}

test("each allowed tool passes and is rebuilt with the fixed model", () => {
  for (const tool of TOOLS) {
    const r = validateRequest(requestFor(tool));
    assert.equal(r.ok, true, tool);
    if (!r.ok) continue;
    assert.equal(r.toolName, tool);
    assert.equal(r.input.modelId, MODEL_ID);
    assert.deepEqual(r.input.toolConfig?.toolChoice, { tool: { name: tool } });
  }
});

test("modelId may be omitted or repeat the fixed one, never another", () => {
  const { modelId: _omit, ...withoutModel } = requestFor("report_risk");
  assert.equal(validateRequest(withoutModel).ok, true);
  assert.equal(reason(requestFor("report_risk", { modelId: "anthropic.claude-haiku-5-5" })), "model_not_allowed");
  assert.equal(reason(requestFor("report_risk", { modelId: "us.amazon.nova-pro-v1:0" })), "model_not_allowed");
  assert.equal(reason(requestFor("report_risk", { modelId: 5 })), "model_not_allowed");
});

test("an unsupported tool name is rejected", () => {
  const body = requestFor("report_risk");
  const cfg = body.toolConfig as { tools: Array<{ toolSpec: { name: string } }>; toolChoice: { tool: { name: string } } };
  cfg.tools[0] = { toolSpec: { ...cfg.tools[0].toolSpec, name: "delete_everything" } };
  cfg.toolChoice = { tool: { name: "delete_everything" } };
  assert.equal(reason(body), "tool_not_allowed");
});

test("toolChoice must force the declared tool", () => {
  const base = requestFor("answer_question");
  const spec = (base.toolConfig as { tools: unknown[] }).tools;
  assert.equal(reason({ ...base, toolConfig: { tools: spec, toolChoice: { auto: {} } } }), "invalid_tool_choice");
  assert.equal(reason({ ...base, toolConfig: { tools: spec, toolChoice: { tool: { name: "report_risk" } } } }), "invalid_tool_choice");
  assert.equal(reason({ ...base, toolConfig: { tools: spec } }), "invalid_tool_config");
});

test("exactly one tool is allowed", () => {
  const base = requestFor("report_risk");
  const cfg = base.toolConfig as { tools: unknown[]; toolChoice: unknown };
  assert.equal(reason({ ...base, toolConfig: { ...cfg, tools: [...cfg.tools, ...cfg.tools] } }), "invalid_tool_config");
  assert.equal(reason({ ...base, toolConfig: { ...cfg, tools: [] } }), "invalid_tool_config");
});

test("maxTokens: the exact limit passes, one more is rejected, missing means the limit", () => {
  for (const tool of TOOLS) {
    const limit = TOOL_LIMITS[tool];
    const ok = validateRequest(requestFor(tool, { inferenceConfig: { maxTokens: limit } }));
    assert.equal(ok.ok && ok.input.inferenceConfig?.maxTokens, limit, tool);
    assert.equal(reason(requestFor(tool, { inferenceConfig: { maxTokens: limit + 1 } })), "max_tokens_exceeded", tool);
    const missing = validateRequest(requestFor(tool, { inferenceConfig: {} }));
    assert.equal(missing.ok && missing.input.inferenceConfig?.maxTokens, limit, tool);
    const { inferenceConfig: _omit, ...noConfig } = requestFor(tool);
    const none = validateRequest(noConfig);
    assert.equal(none.ok && none.input.inferenceConfig?.maxTokens, limit, tool);
  }
  assert.equal(TOOL_LIMITS.report_risk, 800);
  assert.equal(TOOL_LIMITS.answer_question, 400);
  assert.equal(TOOL_LIMITS.assign_categories, 1000);
});

test("invalid maxTokens and temperature are rejected", () => {
  for (const bad of [0, -1, 1.5, "400", null, Number.NaN]) {
    assert.equal(reason(requestFor("answer_question", { inferenceConfig: { maxTokens: bad } })), "invalid_inference_config", String(bad));
  }
  assert.equal(reason(requestFor("answer_question", { inferenceConfig: { temperature: 2 } })), "invalid_inference_config");
  assert.equal(reason(requestFor("answer_question", { inferenceConfig: { topP: 0.5 } })), "invalid_inference_config");
  const ok = validateRequest(requestFor("answer_question", { inferenceConfig: { maxTokens: 100, temperature: 0 } }));
  assert.equal(ok.ok && ok.input.inferenceConfig?.temperature, 0);
});

test("unknown top-level fields are rejected", () => {
  assert.equal(reason(requestFor("report_risk", { additionalModelRequestFields: { inferenceConfig: { topK: 1 } } })), "unknown_field");
  assert.equal(reason(requestFor("report_risk", { guardrailConfig: {} })), "unknown_field");
});

test("system and messages must be one text block each, and the message must come from the user", () => {
  assert.equal(reason(requestFor("report_risk", { system: [] })), "invalid_system");
  assert.equal(reason(requestFor("report_risk", { system: [{ text: "a" }, { text: "b" }] })), "invalid_system");
  assert.equal(reason(requestFor("report_risk", { system: [{ text: "" }] })), "invalid_system");
  assert.equal(reason(requestFor("report_risk", { messages: [] })), "invalid_messages");
  assert.equal(
    reason(requestFor("report_risk", { messages: [{ role: "assistant", content: [{ text: "x" }] }] })),
    "invalid_messages"
  );
  assert.equal(
    reason(requestFor("report_risk", { messages: [{ role: "user", content: [{ image: { format: "png" } }] }] })),
    "invalid_messages"
  );
  assert.equal(
    reason(requestFor("report_risk", { messages: [{ role: "user", content: [{ text: "x" }, { text: "y" }] }] })),
    "invalid_messages"
  );
});

test("oversized text is rejected", () => {
  assert.equal(reason(requestFor("report_risk", { system: [{ text: "s".repeat(8_001) }] })), "invalid_system");
  assert.equal(
    reason(requestFor("report_risk", { messages: [{ role: "user", content: [{ text: "u".repeat(20_001) }] }] })),
    "invalid_messages"
  );
  const edge = validateRequest(requestFor("report_risk", { messages: [{ role: "user", content: [{ text: "u".repeat(20_000) }] }] }));
  assert.equal(edge.ok, true);
});

test("tool schema must be an object schema and stay small", () => {
  const base = requestFor("answer_question");
  const withSchema = (json: unknown) => ({
    ...base,
    toolConfig: {
      tools: [{ toolSpec: { name: "answer_question", inputSchema: { json } } }],
      toolChoice: { tool: { name: "answer_question" } },
    },
  });
  assert.equal(reason(withSchema({ type: "array" })), "invalid_tool_schema");
  assert.equal(reason(withSchema("nope")), "invalid_tool_schema");
  assert.equal(reason(withSchema({ type: "object", properties: { a: { type: "string", description: "x".repeat(9_000) } } })), "tool_schema_too_large");
  assert.equal(validateRequest(withSchema({ type: "object", properties: {} })).ok, true);
});

test("non-object bodies are rejected", () => {
  for (const bad of [null, undefined, 5, "x", [], true]) assert.equal(reason(bad), "body_not_object");
});

test("a __proto__ key is rejected, not merged", () => {
  const body = JSON.parse('{"__proto__":{"polluted":true},"system":[{"text":"a"}]}');
  assert.equal(reason(body), "unknown_field");
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});
