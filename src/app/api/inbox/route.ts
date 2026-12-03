import { NextResponse } from "next/server";
import { clearInboxEvents, deleteInboxEvent, listInboxEvents } from "@/lib/inbox/ingest";
import { getUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const userId = await getUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const url = new URL(req.url);
  const sinceRaw = url.searchParams.get("since");
  const limitRaw = url.searchParams.get("limit");

  let since: Date | undefined;
  if (sinceRaw) {
    const d = new Date(sinceRaw);
    if (Number.isNaN(d.getTime())) {
      return NextResponse.json({ error: "invalid_since" }, { status: 400 });
    }
    since = d;
  }

  const limit = limitRaw ? Number.parseInt(limitRaw, 10) : undefined;
  if (limitRaw && (!Number.isFinite(limit) || (limit ?? 0) <= 0)) {
    return NextResponse.json({ error: "invalid_limit" }, { status: 400 });
  }

  try {
    const events = await listInboxEvents(userId, { since, limit });
    return NextResponse.json({ events }, { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const userId = await getUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const id = new URL(req.url).searchParams.get("id");
  try {
    if (id) {
      const deleted = await deleteInboxEvent(userId, id);
      if (!deleted) return NextResponse.json({ error: "not_found" }, { status: 404 });
      return NextResponse.json({ ok: true });
    }
    const cleared = await clearInboxEvents(userId);
    return NextResponse.json({ ok: true, cleared });
  } catch {
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
}
