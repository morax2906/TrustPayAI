import { NextResponse } from "next/server";
import { getUserId } from "@/lib/session";
import { answerQuestion, chatRequestSchema, loadScan } from "@/lib/risk/chat";
import { chatHaikuAllowed, consumeChat } from "@/lib/risk/usage";

export const dynamic = "force-dynamic";
export const maxDuration = 10;

/** Single-turn question about one of the user's own scans. */
export async function POST(req: Request) {
  const userId = await getUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const parsed = chatRequestSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "invalid_input" }, { status: 400 });

  try {
    const scan = await loadScan(userId, parsed.data.scanId);
    if (!scan) return NextResponse.json({ error: "not_found" }, { status: 404 });
    if (!(await consumeChat(userId))) {
      return NextResponse.json({ error: "rate_limited" }, { status: 429 });
    }
    const allowLlm = await chatHaikuAllowed().catch(() => false);
    return NextResponse.json(await answerQuestion(scan, parsed.data.question, { allowLlm }));
  } catch {
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
}