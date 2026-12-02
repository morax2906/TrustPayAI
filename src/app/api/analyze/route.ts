import { NextResponse } from "next/server";
import { getUserId } from "@/lib/session";
import { runScan } from "@/lib/risk/pipeline";
import { analyzeRequestSchema } from "@/lib/risk/schema";
import { consumeScan, llmAllowed } from "@/lib/risk/usage";

export const dynamic = "force-dynamic";
// Model timeout (5s) plus URL lookups (2.5s, in parallel with the DB) plus DB calls.
export const maxDuration = 10;

export async function POST(req: Request) {
  const userId = await getUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const parsed = analyzeRequestSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "invalid_input" }, { status: 400 });

  try {
    if (!(await consumeScan(userId))) {
      return NextResponse.json({ error: "rate_limited" }, { status: 429 });
    }
    // If the budget check itself fails, stay on heuristics rather than risk uncapped spend.
    const allowLlm = await llmAllowed().catch(() => false);
    return NextResponse.json(await runScan(userId, parsed.data, { allowLlm }));
  } catch (err) {
    // Fixed codes only: never log user content or secrets.
    const e = err as { name?: string; code?: string };
    console.error("analyze_failed", e.name ?? "unknown", e.code ?? "");
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
}