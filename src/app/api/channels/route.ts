import { NextResponse } from "next/server";
import { ChannelLimitError, createChannel, listChannels } from "@/lib/inbox/channels";
import { createChannelSchema } from "@/lib/inbox/schema";
import { getUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET() {
  const userId = await getUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  try {
    const channels = await listChannels(userId);
    return NextResponse.json({ channels }, { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const userId = await getUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const parsed = createChannelSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_input" }, { status: 400 });
  }

  try {
    const created = await createChannel(userId, parsed.data);
    return NextResponse.json(created, {
      status: 201,
      headers: { "cache-control": "no-store" },
    });
  } catch (err) {
    if (err instanceof ChannelLimitError) {
      return NextResponse.json({ error: "channel_limit" }, { status: 409 });
    }
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
}
