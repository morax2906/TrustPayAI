import { NextResponse } from "next/server";
import { authenticateChannelToken } from "@/lib/inbox/channels";
import { ingestInboxMessage } from "@/lib/inbox/ingest";
import { ingestBatchRequestSchema, ingestRequestSchema } from "@/lib/inbox/schema";
import { getUserId } from "@/lib/session";

export const dynamic = "force-dynamic";
export const maxDuration = 10;

const CORS_HEADERS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "Authorization, Content-Type",
  "access-control-max-age": "86400",
  "cache-control": "no-store",
};

function withCors(res: NextResponse): NextResponse {
  for (const [k, v] of Object.entries(CORS_HEADERS)) {
    res.headers.set(k, v);
  }
  return res;
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(req: Request) {
  const authHeader = req.headers.get("authorization");
  let userId: string | null = null;
  let channelId: string | null = null;
  let channelSource: "chrome_extension" | "pwa_share" | "email_inbound" | "telegram_bot" | "manual_webhook" =
    "manual_webhook";
  let autoAi = false;

  if (authHeader) {
    const channel = await authenticateChannelToken(authHeader).catch(() => null);
    if (!channel) {
      return withCors(NextResponse.json({ error: "invalid_token" }, { status: 401 }));
    }
    userId = channel.userId;
    channelId = channel.channelId;
    channelSource = channel.source;
    autoAi = channel.autoAi;
  } else {
    userId = await getUserId();
    if (!userId) {
      return withCors(NextResponse.json({ error: "unauthorized" }, { status: 401 }));
    }
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return withCors(NextResponse.json({ error: "invalid_json" }, { status: 400 }));
  }

  const batchParsed = ingestBatchRequestSchema.safeParse(body);
  if (batchParsed.success) {
    try {
      const results = [];
      for (let i = 0; i < batchParsed.data.items.length; i += 3) {
        const chunk = batchParsed.data.items.slice(i, i + 3);
        const settled = await Promise.all(
          chunk.map((item) =>
            ingestInboxMessage({
              userId: userId!,
              channelId,
              source: authHeader ? channelSource : item.source ?? "manual_webhook",
              autoAi,
              input: item,
            })
          )
        );
        results.push(...settled);
      }
      return withCors(
        NextResponse.json({
          results,
          count: results.length,
          shouldAlertCount: results.filter((r) => r.shouldAlert).length,
        })
      );
    } catch {
      return withCors(NextResponse.json({ error: "server_error" }, { status: 500 }));
    }
  }

  const parsed = ingestRequestSchema.safeParse(body);
  if (!parsed.success) {
    return withCors(NextResponse.json({ error: "invalid_input" }, { status: 400 }));
  }

  try {
    const result = await ingestInboxMessage({
      userId,
      channelId,
      source: authHeader ? channelSource : parsed.data.source ?? "manual_webhook",
      autoAi,
      input: parsed.data,
    });
    return withCors(NextResponse.json(result));
  } catch {
    return withCors(NextResponse.json({ error: "server_error" }, { status: 500 }));
  }
}
