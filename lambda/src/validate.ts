import type { ConverseCommandInput, ToolInputSchema } from "@aws-sdk/client-bedrock-runtime";
import {
  MAX_SCHEMA_JSON_CHARS,
  MAX_SYSTEM_CHARS,
  MAX_TOOL_DESCRIPTION_CHARS,
  MAX_USER_TEXT_CHARS,
  MODEL_ID,
  TOOL_LIMITS,
  isToolName,
  type ToolName,
} from "./config";

/**
 * Request validation. The body is the subset of Bedrock Converse input that the app sends:
 * one system block, one user message, exactly one tool that is forced with toolChoice, and maxTokens.
 * Anything else is rejected, so the proxy cannot be used as a general Bedrock gateway.
 * Reasons are fixed codes. They never include values taken from the request.
 */

export type ValidationResult =
  | { ok: true; toolName: ToolName; input: ConverseCommandInput }
  | { ok: false; reason: string };

type Obj = Record<string, unknown>;

const fail = (reason: string): ValidationResult => ({ ok: false, reason });
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const keysWithin = (o: Obj, allowed: readonly string[]) => Object.keys(o).every((k) => allowed.includes(k));
const keysExactly = (o: Obj, allowed: readonly string[]) =>
  keysWithin(o, allowed) && allowed.every((k) => Object.hasOwn(o, k));
const isText = (v: unknown, max: number): v is string => typeof v === "string" && v.length >= 1 && v.length <= max;

/** `[{ text }]` with exactly one block that has only a `text` field. */
function singleTextBlock(v: unknown, max: number): string | null {
  if (!Array.isArray(v) || v.length !== 1) return null;
  const block = v[0];
  if (!isObj(block) || !keysExactly(block, ["text"]) || !isText(block.text, max)) return null;
  return block.text;
}

export function validateRequest(body: unknown): ValidationResult {
  if (!isObj(body)) return fail("body_not_object");
  if (!keysWithin(body, ["modelId", "system", "messages", "toolConfig", "inferenceConfig"])) return fail("unknown_field");

  // The model is fixed on the server. A caller may repeat it, but never choose another one.
  if (Object.hasOwn(body, "modelId") && body.modelId !== MODEL_ID) return fail("model_not_allowed");

  const systemText = singleTextBlock(body.system, MAX_SYSTEM_CHARS);
  if (systemText === null) return fail("invalid_system");

  if (!Array.isArray(body.messages) || body.messages.length !== 1) return fail("invalid_messages");
  const message = body.messages[0];
  if (!isObj(message) || !keysExactly(message, ["role", "content"]) || message.role !== "user") {
    return fail("invalid_messages");
  }
  const userText = singleTextBlock(message.content, MAX_USER_TEXT_CHARS);
  if (userText === null) return fail("invalid_messages");

  const toolConfig = body.toolConfig;
  if (!isObj(toolConfig) || !keysExactly(toolConfig, ["tools", "toolChoice"])) return fail("invalid_tool_config");
  if (!Array.isArray(toolConfig.tools) || toolConfig.tools.length !== 1) return fail("invalid_tool_config");
  const tool = toolConfig.tools[0];
  if (!isObj(tool) || !keysExactly(tool, ["toolSpec"]) || !isObj(tool.toolSpec)) return fail("invalid_tool_config");
  const spec = tool.toolSpec;
  if (!keysWithin(spec, ["name", "description", "inputSchema"])) return fail("invalid_tool_config");
  if (!isToolName(spec.name)) return fail("tool_not_allowed");
  const toolName = spec.name;
  if (Object.hasOwn(spec, "description") && !isText(spec.description, MAX_TOOL_DESCRIPTION_CHARS)) {
    return fail("invalid_tool_config");
  }
  const schema = spec.inputSchema;
  if (!isObj(schema) || !keysExactly(schema, ["json"]) || !isObj(schema.json)) return fail("invalid_tool_schema");
  // Nova needs an object at the top level of the tool input schema.
  if (schema.json.type !== "object") return fail("invalid_tool_schema");
  if (JSON.stringify(schema.json).length > MAX_SCHEMA_JSON_CHARS) return fail("tool_schema_too_large");

  // The tool is always forced, and it must be the one that was declared.
  const choice = toolConfig.toolChoice;
  if (!isObj(choice) || !keysExactly(choice, ["tool"]) || !isObj(choice.tool)) return fail("invalid_tool_choice");
  if (!keysExactly(choice.tool, ["name"]) || choice.tool.name !== toolName) return fail("invalid_tool_choice");

  // maxTokens: never above the tool's limit. Missing means the limit itself.
  const limit = TOOL_LIMITS[toolName];
  let maxTokens: number = limit;
  let temperature: number | undefined;
  if (Object.hasOwn(body, "inferenceConfig")) {
    const cfg = body.inferenceConfig;
    if (!isObj(cfg) || !keysWithin(cfg, ["maxTokens", "temperature"])) return fail("invalid_inference_config");
    if (Object.hasOwn(cfg, "maxTokens")) {
      const m = cfg.maxTokens;
      if (typeof m !== "number" || !Number.isInteger(m) || m < 1) return fail("invalid_inference_config");
      if (m > limit) return fail("max_tokens_exceeded");
      maxTokens = m;
    }
    if (Object.hasOwn(cfg, "temperature")) {
      const t = cfg.temperature;
      if (typeof t !== "number" || !Number.isFinite(t) || t < 0 || t > 1) return fail("invalid_inference_config");
      temperature = t;
    }
  }

  // Rebuild the input from validated parts only, so nothing unchecked reaches Bedrock.
  const input: ConverseCommandInput = {
    modelId: MODEL_ID,
    system: [{ text: systemText }],
    messages: [{ role: "user", content: [{ text: userText }] }],
    toolConfig: {
      tools: [
        {
          toolSpec: {
            name: toolName,
            ...(typeof spec.description === "string" ? { description: spec.description } : {}),
            inputSchema: { json: schema.json } as unknown as ToolInputSchema,
          },
        },
      ],
      toolChoice: { tool: { name: toolName } },
    },
    inferenceConfig: { maxTokens, ...(temperature !== undefined ? { temperature } : {}) },
  };
  return { ok: true, toolName, input };
}
