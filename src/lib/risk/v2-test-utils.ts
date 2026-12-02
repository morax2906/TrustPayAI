import { readFileSync } from "node:fs";
import type { ConverseCommandOutput } from "@aws-sdk/client-bedrock-runtime";
import { analyzeHeuristic } from "./heuristic";
import type { Send } from "./llm";
import { analyzeRequestSchema, type AiAssessment, type AnalyzeRequest, type AnalyzeResponse } from "./schema";

/** Helpers shared by the V2 tests. Not a test file itself. */

type Sample = { id: string; type: string; label: string; content: string };

const read = (name: string) =>
  JSON.parse(readFileSync(new URL(`../../../eval/${name}`, import.meta.url), "utf8")) as Sample[];

// Tracked files only: hard_samples.json is gitignored and may be missing. The failing hard samples are copied
// into real_scam_samples.json (s16, n10) and expanded_samples.json.
const ALL = [...read("samples.json"), ...read("real_scam_samples.json"), ...read("expanded_samples.json")];

export function sample(id: string): AnalyzeRequest {
  const s = ALL.find((x) => x.id === id);
  if (!s) throw new Error(`unknown sample ${id}`);
  return analyzeRequestSchema.parse({ type: s.type, content: s.content });
}

export const label = (id: string): string => ALL.find((x) => x.id === id)?.label ?? "";

export const request = (type: AnalyzeRequest["type"], content: string): AnalyzeRequest =>
  analyzeRequestSchema.parse({ type, content });

export const heuristic = (type: AnalyzeRequest["type"], content: string): AnalyzeResponse =>
  analyzeHeuristic(request(type, content));

export const codesOf = (r: AnalyzeResponse): string[] => r.signals.map((s) => s.code);

/** A valid V2 assessment with overrides. Defaults to a confident benign warning. */
export function assessment(over: Partial<AiAssessment> = {}): AiAssessment {
  return {
    verdict: "benign",
    confidence: 0.9,
    intent: "educate_warn",
    requestedAction: { type: "none", directedAtReader: false },
    evidence: [],
    explanation: "test",
    uncertainty: { level: "low", reasons: [], missing: "" },
    ...over,
  };
}

function toolReply(input: unknown): ConverseCommandOutput {
  return {
    $metadata: {},
    output: { message: { role: "assistant", content: [{ toolUse: { toolUseId: "t", name: "report_risk", input: input as never } }] } },
    stopReason: "tool_use",
    usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
    metrics: { latencyMs: 1 },
  };
}

/** A fake model transport that returns `input` as the tool call and counts how often it is used. */
export function fakeModel(input: unknown): { send: Send; calls: () => number; lastSystem: () => string; lastUser: () => string } {
  let n = 0;
  let system = "";
  let user = "";
  const send: Send = async (i) => {
    n += 1;
    system = i.system?.map((b) => ("text" in b ? b.text : "")).join("") ?? "";
    user = i.messages?.[0]?.content?.map((b) => ("text" in b ? b.text : "")).join("") ?? "";
    return toolReply(input);
  };
  return { send, calls: () => n, lastSystem: () => system, lastUser: () => user };
}

/** A transport that always throws. */
export function brokenModel(): { send: Send; calls: () => number } {
  let n = 0;
  return {
    send: async () => {
      n += 1;
      throw new Error("down");
    },
    calls: () => n,
  };
}
