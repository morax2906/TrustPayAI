import { MODEL_ID, SECRET_HEADER, type ToolName } from "./config";
import type { BedrockLike, ProxyEvent } from "./handler";
import { ConverseCommand, type ConverseCommandInput, type ConverseCommandOutput } from "@aws-sdk/client-bedrock-runtime";

/**
 * Test helpers. The tool specs below are copies of the ones in src/lib (llm.ts, chat.ts, categorize-llm.ts).
 * src/lib/risk/lambda-proxy-compat.test.ts checks the proxy against the real callers, so drift shows up there.
 */

export const SECRET = "test-secret-0123456789-0123456789-abcdef";

export const SCAN_SPEC = {
  toolSpec: {
    name: "report_risk",
    description: "Report the risk assessment of the content.",
    inputSchema: {
      json: {
        type: "object",
        properties: {
          score: { type: "integer", minimum: 0, maximum: 100 },
          level: { type: "string", enum: ["safe", "caution", "high"] },
          signals: {
            type: "array",
            maxItems: 20,
            items: {
              type: "object",
              properties: { code: { type: "string" }, label: { type: "string" }, evidence: { type: "string" } },
              required: ["code", "label", "evidence"],
            },
          },
          evidence: { type: "array", maxItems: 20, items: { type: "string" } },
          recommendation: { type: "string" },
          confidence: { type: "number", minimum: 0, maximum: 1 },
        },
        required: ["score", "level", "signals", "evidence", "recommendation", "confidence"],
      },
    },
  },
};

export const CHAT_SPEC = {
  toolSpec: {
    name: "answer_question",
    description: "Answer the user's question about the scan result.",
    inputSchema: {
      json: { type: "object", properties: { answer: { type: "string" } }, required: ["answer"] },
    },
  },
};

export const CATEGORIZE_SPEC = {
  toolSpec: {
    name: "assign_categories",
    description: "Assign a category to each transaction by index.",
    inputSchema: {
      json: {
        type: "object",
        properties: {
          items: {
            type: "array",
            items: {
              type: "object",
              properties: {
                i: { type: "integer" },
                category: {
                  type: "string",
                  enum: ["food", "transport", "shopping", "bills", "entertainment", "health", "education", "transfer", "other"],
                },
              },
              required: ["i", "category"],
            },
          },
        },
        required: ["items"],
      },
    },
  },
};

export const SPECS: Record<ToolName, unknown> = {
  report_risk: SCAN_SPEC,
  answer_question: CHAT_SPEC,
  assign_categories: CATEGORIZE_SPEC,
};

/** A valid request body for one tool, in the shape the app sends. */
export function requestFor(tool: ToolName, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    modelId: MODEL_ID,
    system: [{ text: "system prompt" }],
    messages: [{ role: "user", content: [{ text: "user message" }] }],
    toolConfig: { tools: [SPECS[tool]], toolChoice: { tool: { name: tool } } },
    inferenceConfig: { maxTokens: 100 },
    ...overrides,
  };
}

export function eventFor(body: unknown, headers: Record<string, string> = { [SECRET_HEADER]: SECRET }): ProxyEvent {
  return {
    requestContext: { http: { method: "POST" } },
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
    isBase64Encoded: false,
  };
}

export function bedrockOutput(toolName: string, input: unknown): ConverseCommandOutput {
  return {
    $metadata: {},
    output: { message: { role: "assistant", content: [{ toolUse: { toolUseId: "t1", name: toolName, input: input as never } }] } },
    stopReason: "tool_use",
    usage: { inputTokens: 120, outputTokens: 30, totalTokens: 150 },
    metrics: { latencyMs: 400 },
  };
}

/** Mock Bedrock client. Records every command and the abort signal it was sent with. */
export function mockClient(impl?: (input: ConverseCommandInput, signal?: AbortSignal) => Promise<ConverseCommandOutput>) {
  const calls: Array<{ input: ConverseCommandInput; signal?: AbortSignal }> = [];
  const client: BedrockLike = {
    async send(command: ConverseCommand, options) {
      assertConverse(command);
      calls.push({ input: command.input, signal: options?.abortSignal });
      return impl ? impl(command.input, options?.abortSignal) : bedrockOutput("report_risk", { ok: true });
    },
  };
  return { client, calls };
}

function assertConverse(command: unknown): asserts command is ConverseCommand {
  if (!(command instanceof ConverseCommand)) throw new Error("expected a ConverseCommand");
}
