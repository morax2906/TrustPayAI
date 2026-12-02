import { NextResponse } from "next/server";
import { markInboxEventRead } from "@/lib/inbox/ingest";
import { getUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function PATCH(_req: Request, { params }: { params: { id: string } }) {
  const userId = await getUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  try {
    await markInboxEventRead(userId, params.id);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
}
