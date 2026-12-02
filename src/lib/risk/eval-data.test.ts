import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { analyzeRequestSchema } from "./schema";

type Sample = {
  id: string;
  type: string;
  label: string;
  content: string;
  scenario?: string;
  difficulty?: string;
  expectedSignals?: string[];
};

const read = (name: string) =>
  JSON.parse(readFileSync(new URL(`../../../eval/${name}`, import.meta.url), "utf8")) as Sample[];

const expanded = read("expanded_samples.json");
// Only tracked files: hard_samples.json is gitignored and may be missing.
const others = [...read("samples.json"), ...read("real_scam_samples.json")];

/** Codes that heuristic.ts can emit from message or URL content (no spending, network or pre-transfer codes). */
const CONTENT_CODES = new Set([
  "otp_request", "credential_request", "urgency", "prize_bait", "authority_impersonation", "delivery_scam",
  "job_scam", "wrong_transfer", "investment_scam", "transfer_request", "prompt_injection", "brand_link_mismatch",
  "punycode_domain", "ip_host", "userinfo_in_url", "url_shortener", "bad_tld", "brand_impersonation", "no_https",
]);
const SCENARIOS = new Set([
  "bank_impersonation", "otp_credential_theft", "phishing_url", "fake_delivery_fee", "online_job", "investment",
  "wrong_transfer", "prize_gift", "authority_impersonation", "prompt_injection", "safe_message", "hard_negative",
]);
const DIFFICULTIES = new Set(["easy", "medium", "hard"]);

const norm = (t: string) =>
  t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").toLowerCase().replace(/\s+/g, " ").trim();

// Data checks only. Whether the engine gets each verdict right is reported by `npm run eval`, not gated here.
test("expanded samples follow the schema", () => {
  const problems: string[] = [];
  for (const s of expanded) {
    if (!analyzeRequestSchema.safeParse({ type: s.type, content: s.content }).success) problems.push(`${s.id}: request`);
    if (s.label !== "scam" && s.label !== "safe") problems.push(`${s.id}: label`);
    if (!s.scenario || !SCENARIOS.has(s.scenario)) problems.push(`${s.id}: scenario`);
    if (!s.difficulty || !DIFFICULTIES.has(s.difficulty)) problems.push(`${s.id}: difficulty`);
    if (!Array.isArray(s.expectedSignals)) {
      problems.push(`${s.id}: expectedSignals`);
      continue;
    }
    for (const c of s.expectedSignals) if (!CONTENT_CODES.has(c)) problems.push(`${s.id}: unknown code ${c}`);
    if (s.label === "scam" && s.expectedSignals.length === 0) problems.push(`${s.id}: scam without expected signals`);
    if (s.label === "safe" && s.expectedSignals.length > 0) problems.push(`${s.id}: safe with expected signals`);
    if (s.label === "safe" && (s.scenario?.includes("theft") || s.scenario === "prompt_injection")) problems.push(`${s.id}: scenario/label`);
    if (s.type === "url" && !/^https?:\/\/\S+$/.test(s.content)) problems.push(`${s.id}: url content`);
  }
  assert.deepEqual(problems, []);
});

test("expanded samples have no duplicate ids or contents", () => {
  const ids = new Map<string, number>();
  const contents = new Map<string, string>();
  const dup: string[] = [];
  for (const s of expanded) {
    ids.set(s.id, (ids.get(s.id) ?? 0) + 1);
    const key = norm(s.content);
    const prev = contents.get(key);
    if (prev) dup.push(`${s.id}=${prev}`);
    contents.set(key, s.id);
  }
  Array.from(ids).forEach(([id, n]) => {
    if (n > 1) dup.push(`id ${id} x${n}`);
  });
  for (const s of others) {
    if (ids.has(s.id)) dup.push(`id ${s.id} also in existing files`);
    const prev = contents.get(norm(s.content));
    if (prev) dup.push(`${prev}=existing ${s.id}`);
  }
  assert.deepEqual(dup, []);
});
