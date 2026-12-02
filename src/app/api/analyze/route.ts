import { NextResponse } from "next/server";
import { getUserId } from "@/lib/session";
import { handleScan } from "@/lib/risk/scan-request";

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

  const result = await handleScan(userId, body);
  return NextResponse.json(result.body, { status: result.status });
}
